/**
 * The platform's import checks: one layer table over every file, and each workspace's banned
 * names over its import closure.
 *
 * **The layers** (`layers.ts`). Every script under `platform/` and `scripts/` is in exactly
 * one layer by its path, and each of its imports must land where its layer may import
 * (`layerProblems`); a workflow's inline module is held the same way (`inlineImports`).
 * Imports are read from the syntax tree, every way one module names another, and one that
 * names a path (a relative one, or a workspace by its package) is held by the file a run
 * loads, by the runtime's rule alone (`pathOf`): the file it names, else the bundler's
 * extensions, else a folder's `main`, then its index, however it is spelled
 * (`./../../owner/...` included), never a declaration it does not name; one that lands on no
 * file (a query, a path out of the repository) is refused. Over the table lies
 * the cutover layer (`cutover.ts`): the files the cutover's manifest deletes may import one
 * another, and a file that stays imports them only where the manifest names the import. Where
 * a layer limits what it takes of a module (`names`), it takes only the names listed
 * (`nameViolations`), and each package, path and Worker the table names is one its files use
 * (`unusedAllowances`). `ci/guards/isolation.test.ts` holds it over every file, with what each
 * workspace owes (`owed.ts`) the only exceptions.
 *
 * **Banned names** (`<workspace>/guards/rules.ts`, `ImportRules`). A workspace names what no
 * source of its own may use (an identifier, a private name or any string, template parts
 * included), anywhere or outside one file, or a runtime's global alone (`global`: an
 * object's own member of its name is not it). An import's or re-export's module, where it is
 * one of Node's own, is held in both its spellings (`https` and `node:https`). Absolute
 * specifiers, dynamic `import()`,
 * `require` and type imports by path are refused. The rules hold over the import closure: each
 * module a source reaches by a path (a relative specifier, or one that names a workspace by
 * its package, `@tinyassets/contract/src/x`, held where the layer table holds it), however
 * deep, is checked as the workspace's own source is, a module outside every Worker's `src/` on
 * the way read from disk.
 * A job (`job`, a workspace run in Node rather than deployed) is held the same way from its
 * own folder. A workspace names, too, the files its closure never holds (`unreached`), each
 * with its reason: a source anywhere in the closure that imports one, every way the walk reads
 * an import, is refused by the path the import resolves to, however it is spelled: a plane's
 * contract names none of the bindings it is the contract of (`postmaster-isolation-files.md`).
 *
 * Tripwires for our own code (a split spelling such as `env["GATEWAY_" + "KEYRING"]` is not
 * seen), not proof against deliberate evasion.
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, posix } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

import { PLATFORM, REPO } from "../paths.ts";
import { readWrangler, workerFolders } from "../wrangler.ts";
import { type CutoverLayer, cutoverLayer, isGone, pythonLoads } from "./cutover.ts";
import { INLINE, type Layer, LAYERS, SCRIPT, SHARED, SOLE_IMPORTERS, type WorkerAlso }
  from "./layers.ts";
import type { Found } from "./owed.ts";
import { KINDS, parse, reporter, scriptsIn, workerSources } from "./sources.ts";

// -- Banned names -----------------------------------------------------------------------------

export interface BannedName {
  /** What a name must not match (its match is the `%s` of `says`). */
  readonly pattern: RegExp;
  /** The sources that may name it, if any. */
  readonly homes?: readonly string[];
  /**
   * The runtime's global of the name alone (`fetch`): a member's declared name (a method, a
   * property, a key) and a read of a member of an object that is not the global object
   * (`files.fetch`) are not it; a read of the global object's (`globalThis.fetch`,
   * `(globalThis).fetch`) is, and so is the global object itself anywhere but as the object a
   * member is read from (`const g = globalThis`), since an alias would hide the read.
   */
  readonly global?: boolean;
  readonly says: string;
}

/** The names of the global object, whose members are the runtime's globals. */
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(["globalThis", "global", "self", "window"]);

/**
 * The names `file` declares anywhere (a variable, a parameter, a function, a class, an
 * import): where it declares one of `GLOBAL_OBJECTS` (a time `window`, say), that name is its
 * own and not the global object. A tripwire, as the rest: it reads no scopes, so a file that
 * binds `global` in one function may read `global.fetch` in another unseen (a deliberate
 * shadowing, not a slip; `shapes-census.md` says why it stays).
 */
function declaredNames(file: ts.SourceFile): ReadonlySet<string> {
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)
         || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)
         || ts.isImportSpecifier(node) || ts.isImportClause(node)
         || ts.isNamespaceImport(node)) && node.name !== undefined && ts.isIdentifier(node.name)) {
      found.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Whether `node` wraps one expression and only changes its type or grouping. */
export function wrapper(node: ts.Node): node is ts.ParenthesizedExpression | ts.AsExpression
    | ts.NonNullExpression | ts.TypeAssertion | ts.SatisfiesExpression {
  return ts.isParenthesizedExpression(node) || ts.isAsExpression(node)
    || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)
    || ts.isSatisfiesExpression(node);
}

/** `node` with its wrappers taken off. */
export function unwrapped(node: ts.Expression): ts.Expression {
  return wrapper(node) ? unwrapped(node.expression) : node;
}

/** Whether `node` is the global object, its wrappers taken off, unless `own` declares it. */
function globalObject(node: ts.Expression, own: ReadonlySet<string>): boolean {
  const inner = unwrapped(node);
  return ts.isIdentifier(inner) && GLOBAL_OBJECTS.has(inner.text) && !own.has(inner.text);
}

/**
 * Whether `node` names a member, not the global: a member's declared name, or the name read
 * from an object that is not the global object.
 */
function memberName(node: ts.Node, own: ReadonlySet<string>): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return !globalObject(parent.expression, own);
  }
  return (ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent)
          || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent)
          || ts.isPropertyAssignment(parent) || ts.isGetAccessorDeclaration(parent)
          || ts.isSetAccessorDeclaration(parent)) && parent.name === node;
}

/**
 * Whether `node` is the global object handed on rather than read from: anywhere but as the
 * object a member is read from (`globalThis.x`, `(self)["x"]`), a name it declares, a member's
 * name, a type or `typeof`. An alias of it would hide a read of a global.
 */
function globalAlias(node: ts.Node, own: ReadonlySet<string>): boolean {
  if (!ts.isIdentifier(node) || !GLOBAL_OBJECTS.has(node.text) || own.has(node.text)) {
    return false;
  }
  let at: ts.Node = node;
  while (wrapper(at.parent)) {
    at = at.parent;
  }
  const parent = at.parent;
  if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent))
      && parent.expression === at) {
    return false;
  }
  if (at !== node) {
    return true;
  }
  const named = (ts.isVariableDeclaration(parent) || ts.isParameter(parent)
                 || ts.isBindingElement(parent) || ts.isFunctionDeclaration(parent)
                 || ts.isClassDeclaration(parent) || ts.isPropertyAccessExpression(parent)
                 || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)
                 || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)
                 || ts.isMethodSignature(parent) || ts.isImportSpecifier(parent)
                 || ts.isExportSpecifier(parent)) && parent.name === node;
  return !named && !ts.isTypeNode(parent) && !ts.isQualifiedName(parent)
    && !ts.isTypeOfExpression(parent);
}

export interface ImportRules {
  /** The Worker's workspace folder: its own sources are `<worker>/src/`. */
  readonly worker: string;
  /**
   * A workspace that is no Worker but a job run in Node (the cutover's importer): its own
   * sources are the scripts directly in this folder, from `platform/`, not its tests or
   * guards, and no Worker's source guard walks them.
   */
  readonly job?: string;
  /** The Worker, as a problem names it ("the gateway"). */
  readonly called: string;
  /** The names no source may use. */
  readonly banned: readonly BannedName[];
  /** The modules its whole import closure never holds. */
  readonly unreached?: readonly UnreachedModule[];
}

/** A module a workspace's import closure never holds, and why. */
export interface UnreachedModule {
  /** Its file, from `platform/` (`contract/src/files.ts`). */
  readonly path: string;
  /** Why the workspace never reaches it, as a problem says it. */
  readonly reason: string;
}

/** A script's extension, which an import may leave off. */
const EXTENSION = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

/**
 * `specifier` from the source at `path`, as a path from `platform/` without its extension: a
 * relative one from `path`, and one that names a workspace by its package where `pathOf`
 * lands it over the files `has` holds (from `platform/`), as the layer table lands it.
 * Undefined for a package-named one that lands on no file, which the walk refuses; a relative
 * one is joined as text, a file or not.
 */
export function resolved(path: string, specifier: string,
                         has: (path: string) => boolean): string | undefined {
  if (!isWorkspaceNamed(specifier)) {
    return posix.normalize(posix.join(posix.dirname(path), specifier)).replace(EXTENSION, "");
  }
  return pathOf(path, specifier, has, "platform")?.replace(EXTENSION, "");
}

/**
 * The Worker whose own source `path` (from `platform/`, with or without its extension) is:
 * `<folder>/src/...` of a folder that holds a Worker's config. Null for any other module: the
 * contract's, the source records', a job's, a test's.
 */
export function workerOf(path: string): string | null {
  const folder = /^([^/]+)\/src(?:\/|$)/.exec(path)?.[1];
  return folder !== undefined && existsSync(join(PLATFORM, folder, "wrangler.jsonc")) ? folder
    : null;
}

/** Whether the source at `path` (from `platform/`) is one of the workspace's own. */
export function owns(rules: ImportRules, path: string): boolean {
  return rules.job === undefined ? path.startsWith(`${rules.worker}/src/`)
    : posix.dirname(path) === rules.job && !/\.config(?:\.[cm]?[jt]s)?$/.test(path);
}

/**
 * The texts a banned name is matched against in `node`: its own, and where an import or
 * re-export names one of Node's own modules by it, both that module's spellings, as Node loads
 * `https` and `node:https` as one module (`node:sqlite` has no bare one; `./net` is no module
 * of Node's).
 */
function spellings(node: ts.Node, text: string): string[] {
  const parent = node.parent;
  const bare = text.startsWith("node:") ? text.slice("node:".length) : text;
  return (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent))
      && parent.moduleSpecifier === node && isBuiltin(bare) ? [bare, `node:${bare}`] : [text];
}

/** A specifier that names a place, not a package: an absolute path or a URL. */
const ABSOLUTE = /^(?:\/|file:|[a-z][a-z0-9+.-]*:\/\/)/i;

/**
 * Each way `source` (at `path` from `platform/`) breaks `rules`. A banned name is the runtime's,
 * so a type's own declaration (an interface, a type alias), which no runtime runs, names none:
 * a tool's name there (the table's `fetch`) is data.
 */
export function isolationProblems(rules: ImportRules, path: string, source: string): string[] {
  const file = parse(path, source);
  const problems: string[] = [];
  const report = reporter(file, problems);
  const own = declaredNames(file);
  const visit = (node: ts.Node, typed = false): void => {
    typed ||= ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);
    if (!typed && (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)
        || ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node)
        || ts.isTemplateTail(node))) {
      const texts = spellings(node, node.text);
      for (const name of rules.banned) {
        const match = texts.map((text) => name.pattern.exec(text))
          .find((each) => each !== null) ?? null;
        if (match !== null && !(name.homes ?? []).includes(path)
            && !(name.global === true && memberName(node, own))) {
          report(node, name.says.replace("%s", match[0]));
        } else if (name.global === true && !(name.homes ?? []).includes(path)
                   && globalAlias(node, own)) {
          report(node, name.says.replace("%s", `${node.getText(file)}, an alias of the global ` +
                                               "object, which hides a read of a global"));
        }
      }
    }
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        && node.moduleSpecifier !== undefined) {
      if (!ts.isStringLiteralLike(node.moduleSpecifier)) {
        report(node, "imports a computed module");
      } else if (ABSOLUTE.test(node.moduleSpecifier.text)) {
        report(node, `imports ${node.moduleSpecifier.text}, an absolute specifier`);
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      report(node, "imports with require");
    } else if (ts.isCallExpression(node)
               && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                   || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      report(node, "loads a module dynamically");
    } else if (ts.isImportTypeNode(node)) {
      report(node, "imports a type by path");
    }
    ts.forEachChild(node, (child) => visit(child, typed));
  };
  visit(file);
  for (const specifier of pathImports(path, source)) {
    const at = resolved(path, specifier, (each) => isFile(join(PLATFORM, each)));
    for (const module of rules.unreached ?? []) {
      if (at === module.path.replace(EXTENSION, "")) {
        problems.push(`${path}: imports ${module.path}, which ${rules.called} never reaches: ` +
                      module.reason);
      }
    }
  }
  return problems;
}

/**
 * The specifiers `source` reaches that name a path, a relative one or one that names a
 * workspace by its package (`isWorkspaceNamed`): imports and re-exports, a type imported by
 * path (`import("…").T`), `import()` and `require()` of a literal, and `/// <reference path>`.
 */
function pathImports(path: string, source: string): string[] {
  return specifiers(path, source).filter((specifier): specifier is string =>
    specifier !== null && (isRelative(specifier) || isWorkspaceNamed(specifier)));
}

/** A module outside every Worker's `src/` (a test's helper, a guard), read from disk. */
function onDisk(path: string): string | undefined {
  const full = join(PLATFORM, path);
  return !/^[^/]+\/src\//.test(path) && !path.split("/").includes("node_modules")
    && existsSync(full) ? readFileSync(full, "utf8") : undefined;
}

/**
 * Every source `worker`'s own reach by paths (`pathImports`), however
 * deep, with its own: what its bundle holds of ours, and any module outside a Worker's `src/`
 * on the way. A data file (`.json`) is checked by its import's path alone, and one in a
 * Worker's `src/` is in the closure, so another Worker's is seen.
 */
export function closure(worker: string,
                        all: ReadonlyMap<string, string> = workerSources()): Map<string, string> {
  return walk(all, [...all.keys()].filter((path) => path.startsWith(`${worker}/src/`)));
}

/**
 * Every source the workspace's own sources reach, with its own: a Worker's `closure`, or a
 * job's from the scripts in its folder, through the Workers' sources (the contract's).
 */
export function reach(rules: ImportRules): Map<string, string> {
  if (rules.job === undefined) {
    return closure(rules.worker);
  }
  const all = new Map([...workerSources(), ...scriptsIn(rules.job)]);
  return walk(all, [...all.keys()].filter((path) => owns(rules, path)));
}

/**
 * The packages `entry` (a script, from `platform/`) needs installed: what its reach by paths
 * (`pathImports`) names that is neither relative nor Node's own, and `<computed in path>` for each
 * file there that computes one, which could name any. A script a job runs before `npm ci`
 * needs none.
 */
export function packagesOf(entry: string): string[] {
  const found = new Set<string>();
  for (const [path, source] of walk(workerSources(), [entry])) {
    for (const specifier of specifiers(path, source)) {
      if (specifier === null) {
        found.add(`<computed in ${path}>`);
      } else if (!isRelative(specifier) && !isBuiltin(specifier)) {
        found.add(specifier);
      }
    }
  }
  return [...found].sort();
}

/** The extensions a script is imported without (`resolved` drops them), as a bundler tries. */
const SCRIPTS = Object.freeze([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

/** `queue`'s files and every module they reach by paths (`pathImports`), from `all` or disk. */
export function walk(all: ReadonlyMap<string, string>, queue: string[]): Map<string, string> {
  const reached = new Map<string, string>();
  while (queue.length) {
    const path = queue.pop()!;
    const source = all.get(path) ?? onDisk(path);
    if (reached.has(path) || source === undefined) {
      continue;
    }
    reached.set(path, source);
    for (const specifier of pathImports(path, source)) {
      // Any file a load may land on, a data file in a `src/` folder too, which `onDisk`
      // never reads as a script.
      const at = resolved(path, specifier,
                          (each) => all.has(each) || isFile(join(PLATFORM, each)));
      if (at === undefined) {
        throw new Error(`${path} loads ${specifier}, which lands on no file`);
      }
      if (/\.[^/.]+$/.test(at) && workerOf(at) !== null
          && (all.has(at) || existsSync(join(PLATFORM, at)))) {
        reached.set(at, "");  // a Worker's data file (`.json`): reached, never read as a script
      }
      queue.push(...[...SCRIPTS.map((extension) => `${at}${extension}`), `${at}/index.ts`]
        .filter((next) => all.has(next) || onDisk(next) !== undefined));
    }
  }
  return reached;
}

/** Each module `rules` says the closure never holds that is no file, which no import is. */
export function unreachedProblems(rules: ImportRules): string[] {
  return (rules.unreached ?? []).filter((module) => !isFile(join(PLATFORM, module.path)))
    .map((module) => `${module.path}, which ${rules.called} never reaches, is no file`);
}

export interface IsolationTests {
  /** Sources a new file of the workspace could hold, each of which must be refused. */
  readonly sees: readonly (readonly [string, string])[];
  /** Sources that must pass, each named, at its path. */
  readonly allows: readonly (readonly [string, string, string])[];
}

/**
 * The tests every workspace's banned names are held to, from its rules: nothing over its
 * whole import closure breaks them, each of `sees` (as a new source of the workspace) is
 * refused, and each of `allows` passes.
 */
export function isolationTests(rules: ImportRules, tests: IsolationTests): void {
  describe(`${rules.worker} isolation, by its rules`, () => {
    it("finds nothing over the whole import closure", () => {
      const sources = reach(rules);
      expect(sources.size).toBeGreaterThan(0);
      expect(unreachedProblems(rules)).toEqual([]);
      expect([...sources].flatMap(([path, source]) => isolationProblems(rules, path, source)))
        .toEqual([]);
    });

    it.each(tests.sees)("sees %s", (_what, source) => {
      const probe = `${rules.job ?? `${rules.worker}/src`}/probe.ts`;
      expect(isolationProblems(rules, probe, source)).not.toEqual([]);
    });

    it.each(tests.allows)("allows %s", (_what, path, source) => {
      expect(isolationProblems(rules, path, source)).toEqual([]);
    });
  });
}

// -- The layers -------------------------------------------------------------------------------

/** Each pattern's expression, by the pattern and what its placeholders stand for. */
const GLOBS = new Map<string, RegExp>();

/** `pattern` (`layers.ts`'s grammar, without its `!`) as a regular expression. */
function globOf(pattern: string, ws: string | null, worker: string | null,
                workers: readonly string[]): RegExp {
  const key = JSON.stringify([pattern, ws, worker, workers]);
  let glob = GLOBS.get(key);
  if (glob === undefined) {
    glob = compiled(pattern, ws, worker, workers);
    GLOBS.set(key, glob);
  }
  return glob;
}

function compiled(pattern: string, ws: string | null, worker: string | null,
                  workers: readonly string[]): RegExp {
  const escape = (text: string) => text.replace(/[.+^$()|[\]\\?]/g, "\\$&");
  let out = "";
  for (let i = 0; i < pattern.length;) {
    if (pattern.startsWith("**/", i)) {
      out += "(?:[^/]+/)*";
      i += 3;
    } else if (pattern.startsWith("/**", i) && i + 3 === pattern.length) {
      out += "(?:/.*)?";
      i += 3;
    } else if (pattern.startsWith("**", i)) {
      out += ".*";
      i += 2;
    } else if (pattern[i] === "*") {
      out += "[^/]*";
      i += 1;
    } else if (pattern[i] === "{") {
      const end = pattern.indexOf("}", i);
      out += `(?:${pattern.slice(i + 1, end).split(",").map(escape).join("|")})`;
      i = end + 1;
    } else if (pattern.startsWith("<ws>", i)) {
      out += ws === null ? "[^/]+" : escape(ws);
      i += 4;
    } else if (pattern.startsWith("<worker>", i)) {
      out += worker !== null ? escape(worker)
        : workers.length ? `(?:${workers.map(escape).join("|")})` : "(?!)";
      i += 8;
    } else {
      out += escape(pattern[i]!);
      i += 1;
    }
  }
  return new RegExp(`^${out}$`);
}

/** Whether `path` is in `patterns`: the last one that matches it decides. */
function within(patterns: readonly string[], path: string, ws: string | null,
                worker: string | null, workers: readonly string[]): boolean {
  let inside = false;
  for (const pattern of patterns) {
    const negated = pattern.startsWith("!");
    if (globOf(negated ? pattern.slice(1) : pattern, ws, worker, workers).test(path)) {
      inside = !negated;
    }
  }
  return inside;
}

/** The workspace a path from the repository root is in: its folder of `platform/`. */
export function workspaceOf(path: string): string | null {
  return /^platform\/([^/]+)\//.exec(path)?.[1] ?? null;
}

/** The layers `path` (from the repository root) is in: exactly one, unless the table is wrong. */
export function layersOf(path: string, layers: readonly Layer[] = LAYERS,
                         workers: readonly string[] = workerFolders()): Layer[] {
  return layers.filter((layer) => within(layer.files, path, null, null, workers));
}

/**
 * The Worker a file of `ws` is, where `layer`'s files are named by `<worker>`: the folder its
 * `may` names, and its entry in `also`. Null where they are not.
 */
const boundWorker = (layer: Layer, ws: string | null) =>
  ws !== null && layer.files.some((each) => each.includes("<worker>")) ? ws : null;

/** What `layer` lets a file of `ws` import beyond its `may` and `packages`. */
const alsoOf = (layer: Layer, ws: string | null): WorkerAlso => {
  const worker = boundWorker(layer, ws);
  return worker === null ? {} : layer.also?.[worker] ?? {};
};

/** Whether `layer`, holding a file of `ws`, may import what lands at `to`. */
function mayImport(layer: Layer, ws: string | null, to: string,
                   workers: readonly string[]): boolean {
  return within([...layer.may, ...alsoOf(layer, ws).may ?? []], to, ws, boundWorker(layer, ws),
                workers);
}

/** Whether `specifier` names the package `name`, or a subpath of it. */
const namesPackage = (name: string, specifier: string) =>
  specifier === name || specifier.startsWith(`${name}/`);

/** Whether `layer`'s own `packages`, not its `also`, allow the package `specifier` names. */
function packagesAllow(layer: Layer, specifier: string): boolean {
  return "unlisted" in layer.packages ? PACKAGE.test(specifier)
    : layer.packages.some((name) => namesPackage(name, specifier));
}

/** Whether `layer`, holding a file of `ws`, may import the package `specifier` names. */
function mayImportPackage(layer: Layer, ws: string | null, specifier: string): boolean {
  return packagesAllow(layer, specifier)
    || (alsoOf(layer, ws).packages ?? []).some((name) => namesPackage(name, specifier));
}

/**
 * The layers of `ws` other than `layer` (each whose files, named for `ws`, lie in its folder):
 * what a layer that `inherits` may import, too.
 */
function ownLayers(layer: Layer, ws: string, layers: readonly Layer[],
                   workers: readonly string[]): Layer[] {
  return layers.filter((other) => other !== layer && other.files.some((pattern) =>
    !pattern.startsWith("!") && (!pattern.includes("<worker>") || workers.includes(ws))
    && pattern.replaceAll("<ws>", ws).replaceAll("<worker>", ws).startsWith(`platform/${ws}/`)));
}

/**
 * Whether a file `layer` holds, in `ws`, may import what lands at `to`: by its layer's `may`,
 * or, where the layer `inherits`, by its workspace's other layers'.
 */
export function mayLand(layer: Layer, ws: string | null, to: string,
                        layers: readonly Layer[], workers: readonly string[]): boolean {
  return [layer, ...(layer.inherits === true && ws !== null
    ? ownLayers(layer, ws, layers, workers) : [])].some((each) => mayImport(each, ws, to, workers));
}

/** A script whose JSDoc types it (JavaScript), by its name. */
const SCRIPT_DOCS = /\.[cm]?jsx?$/;

/**
 * What a script names as a module, every way: each specifier, or null where it is computed.
 * TypeScript's own pre-processor reads the named ones (imports and re-exports, type ones
 * too, a type imported by path, `import()`, `require()`, `import x = require()` and
 * `/// <reference path>`, as its compiler finds them, at a fifth of a full parse's cost); a
 * script that calls `import(` or `require(` at all is parsed in full for those it computes,
 * and for the types a script's JSDoc imports by path (`@type {import("…").T}`), which the
 * pre-processor does not read.
 */
function specifiers(path: string, source: string): (string | null)[] {
  const named = ts.preProcessFile(source, true, true);
  const found: (string | null)[] = [
    ...named.referencedFiles, ...named.importedFiles,
    ...named.typeReferenceDirectives.filter((each) => isRelative(each.fileName)),
  ].map((each) => each.fileName);
  if (!/\b(?:import|require|createRequire)\s*\(|=\s*require\b|\bimport\.meta\.|\bvi\./
    .test(source)) {
    return found;
  }
  // `require` under another name: `createRequire` itself imported as another
  // (`createRequire as make`), a binding of what it makes or of `require`
  // (`const load = createRequire(…)`, `module.createRequire(…)`, `= require`), and what it
  // makes called at once (`createRequire(…)(…)`).
  const makers = new Set(["createRequire", ...[...source.matchAll(
    /\bcreateRequire\s+as\s+([A-Za-z_$][\w$]*)/g)].map((each) => each[1]!)]);
  const made = (node: ts.Expression): boolean => ts.isCallExpression(node)
    && (ts.isIdentifier(node.expression) ? makers.has(node.expression.text)
      : ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === "createRequire");
  const requires = new Set(["require"]);
  const bind = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
        && node.initializer !== undefined
        && (made(node.initializer)
            || (ts.isIdentifier(node.initializer) && requires.has(node.initializer.text)))) {
      requires.add(node.name.text);
    }
    ts.forEachChild(node, bind);
  };
  const loads = (callee: ts.Expression): "named" | "computed" | null => {
    if (callee.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(callee) && requires.has(callee.text)) || made(callee)) {
      return "named";
    }
    if (!ts.isPropertyAccessExpression(callee)) {
      return null;
    }
    // vitest's loaders name a module as an import does; `import.meta`'s find one at run time.
    if (ts.isIdentifier(callee.expression) && callee.expression.text === "vi"
        && /^(?:mock|doMock|unmock|doUnmock|importActual|importMock)$/.test(callee.name.text)) {
      return "named";
    }
    return ts.isMetaProperty(callee.expression) && /^(?:glob|resolve)$/.test(callee.name.text)
      ? "computed" : null;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportTypeNode(node) && (node.flags & ts.NodeFlags.JSDoc) !== 0
        && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      found.push(node.argument.literal.text);
    }
    // A script's JSDoc is its types; a TypeScript module's is prose.
    for (const doc of SCRIPT_DOCS.test(path) ? (node as { jsDoc?: readonly ts.Node[] }).jsDoc
      ?? [] : []) {
      visit(doc);
    }
    const how = ts.isCallExpression(node) ? loads(node.expression) : null;
    if (how !== null && ts.isCallExpression(node)) {
      const first = node.arguments[0];
      if (how === "computed" || first === undefined || !ts.isStringLiteralLike(first)) {
        found.push(null);
      } else if (node.expression.kind !== ts.SyntaxKind.ImportKeyword
                 && !(ts.isIdentifier(node.expression) && node.expression.text === "require")) {
        found.push(first.text);  // the pre-processor has read `import("…")` and `require("…")`
      }
    }
    ts.forEachChild(node, visit);
  };
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false,
                                   KINDS[posix.extname(path)] ?? ts.ScriptKind.TS);
  bind(file);
  visit(file);
  return found;
}

/**
 * Each package name (`@tinyassets/owner`) of `manifests` (each folder of `platform/` with its
 * `package.json`), with its folder from the repository root. A workspace whose entry is
 * other than its `main` (`exports`, `module`, `browser`) fails here (`mainOf`): `exports`
 * would remap every path its name reaches, and the kit lands a path in its folder as named.
 */
export function packageNames(manifests: ReadonlyMap<string, Manifest>):
    Map<string, string> {
  return new Map([...manifests].flatMap(([folder, json]) => {
    mainOf(`platform/${folder}/package.json`, json);
    return json.name === undefined ? [] : [[json.name, `platform/${folder}`] as const];
  }));
}

/** Each workspace's package name, with its folder (`packageNames`, over `platform/`). */
let packages: Map<string, string> | undefined;
function workspacePackages(): Map<string, string> {
  return packages ??= packageNames(new Map(readdirSync(PLATFORM).flatMap((folder) => {
    const at = join(PLATFORM, folder, "package.json");
    return isFile(at) ? [[folder, JSON.parse(readFileSync(at, "utf8"))] as const] : [];
  })));
}

/**
 * The workspace `specifier` names by its package (`@tinyassets/owner/src/x`): its name and its
 * folder, from the repository root.
 */
function packageWorkspace(specifier: string): readonly [string, string] | undefined {
  return [...workspacePackages()].find(([name]) => namesPackage(name, specifier));
}

/** Whether `specifier` names a workspace by its package (`packageWorkspace`). */
function isWorkspaceNamed(specifier: string): boolean {
  return packageWorkspace(specifier) !== undefined;
}

/**
 * A specifier that names a package or a runtime's module (`vitest/config`, `@scope/name/x`,
 * `node:fs`, `cloudflare:workers`). Any other that is no relative path names a place under
 * another name: an absolute path, a URL, or a path rooted at an expression
 * (`${{ github.workspace }}/platform/…`, `$GITHUB_WORKSPACE/…`).
 */
const PACKAGE =
  /^(?:[a-z][a-z0-9-]*:)?(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*(?:\/[\w.~@/-]+)?$/;

/**
 * A path rooted at an expression a workflow step holds the checkout's folder in
 * (`$GITHUB_WORKSPACE/…`, `${root}/…`, `${{ github.workspace }}/…`): the path from there.
 */
const ROOTED = /^(?:\$\{\{[^}]*\}\}|\$\{[^}]*\}|\$[A-Za-z_]\w*)\/(.+)$/;

/** A specifier relative to its file (`./x`, `../x`, `.`, `..`), as Node reads one. */
function isRelative(specifier: string): boolean {
  return /^\.\.?(?:\/|$)/.test(specifier);
}

/**
 * Each Worker's build output its config imports as data (`rules`' `Data` globs, from its
 * folder): the sandbox's runner, which its build writes before wrangler bundles it, so it is
 * on no disk a check runs on but a built one. A load naming one lands there (`pathOf`, as the
 * file it names), built or not, whatever its extension.
 */
let OUTPUTS: readonly RegExp[] | undefined;
function isBuilt(path: string): boolean {
  OUTPUTS ??= workerFolders().flatMap((folder) =>
    ((readWrangler(join(PLATFORM, folder)).rules ?? []) as { type: string; globs: string[] }[])
      .filter((rule) => rule.type === "Data")
      .flatMap((rule) => rule.globs.map((glob) => globOf(`platform/${folder}/${glob}`, null, null,
                                                          []))));
  return OUTPUTS.some((output) => output.test(path));
}

/** A specifier that names a folder alone (`.`, `..`, a trailing `/`), never a file. */
const FOLDER_ONLY = /(?:^|\/)(?:\.\.?)?$/;

/**
 * The extensions a bundle tries on a stem (`./x`), in its order: esbuild's default
 * `resolveExtensions`, which no build here changes. Never a declaration's.
 */
const STEM = Object.freeze([".tsx", ".ts", ".jsx", ".js", ".css", ".json"]);

/** The TypeScript files esbuild tries for a JavaScript name that is no file (`./x.js`). */
const WRITTEN_FOR: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ".js": [".ts", ".tsx"], ".jsx": [".ts", ".tsx"], ".mjs": [".mts"], ".cjs": [".cts"],
});

/** What of a `package.json` names its entry: `main`, and the fields a bundler reads first. */
export interface Manifest {
  readonly name?: string;
  readonly [field: string]: unknown;
}

/**
 * The entry `manifest` (the `package.json` at `where`) names, `main`, as Node and every bundler
 * here read it. One with `exports`, `module` or `browser` fails: a bundler takes those first,
 * each by its platform (the Workers' `module`), so `main` alone would not be what runs. Its
 * types (`types`, `typings`, `typesVersions`) name no code and are never read.
 */
export function mainOf(where: string, manifest: Manifest): string | undefined {
  const field = (["exports", "module", "browser"] as const)
    .find((each) => manifest[each] !== undefined);
  if (field !== undefined) {
    throw new Error(`${where} has ${field}, which the kit's landing (\`pathOf\`) does not ` +
                    "read: it reads main alone");
  }
  return typeof manifest.main === "string" ? manifest.main : undefined;
}

/**
 * Where `specifier`, from `from`, lands where it names a path (a relative one, or one that
 * names a workspace by its package): on the file a run loads, by the runtime's rule alone. That
 * is the file it names, where `has` holds it or it is a Worker's build output (`isBuilt`),
 * whatever its extension; else, for a JavaScript name, its TypeScript file (`WRITTEN_FOR`);
 * else the stem with each of `STEM`'s extensions; else, as a folder, the entry its
 * `package.json`'s `main` names (`mainOf`; read from disk, as a bundler reads it) by the same
 * rule, then its `index` by `STEM`. A specifier that names a folder alone, or a workspace's
 * package name alone (npm links the folder), takes the folder's rule only. A declaration lands
 * only where a specifier or a `main` names it: no extension tried is one. A specifier with a
 * query or a fragment (`./x.wasm?module`) names no file, and nothing that leaves the
 * repository, by any spelling, is read or landed on, so each lands on no file. `root` is the
 * folder, from the repository root, its caller keys files from (`""`, the root itself, or
 * `"platform"`): `from`, each path `has` is asked and the answer. Null for any other specifier
 * (a package, a runtime's module); undefined for a path that lands on no file, which the edge
 * check and `loadsOf` refuse.
 */
export function pathOf(from: string, specifier: string, has: (path: string) => boolean,
                       root: string): string | null | undefined {
  const named = packageWorkspace(specifier);
  if (!isRelative(specifier) && named === undefined) {
    return null;
  }
  const outside = (path: string) => path === ".." || path.startsWith("../");
  const at = posix.join(root, from);
  const written = (named === undefined ? posix.join(posix.dirname(at), specifier)
    : posix.join(named[1], specifier.slice(named[0].length))).replace(/\/+$/, "");
  const keyed = (path: string) => posix.relative(`/${root}`, `/${path}`);
  const holds = (path: string) => !outside(path) && (has(keyed(path)) || isBuilt(path));
  const asFile = (path: string): string | undefined => {
    const extension = posix.extname(path);
    return [path, ...(WRITTEN_FOR[extension] ?? []).map((each) =>
      `${path.slice(0, -extension.length)}${each}`), ...STEM.map((each) => `${path}${each}`)]
      .find(holds);
  };
  const asIndex = (path: string) => STEM.map((each) => `${path}/index${each}`).find(holds);
  const asFolder = (path: string): string | undefined => {
    const manifest = join(REPO, path, "package.json");
    const main = !outside(path) && isFile(manifest)
      ? mainOf(`${path}/package.json`, JSON.parse(readFileSync(manifest, "utf8")) as Manifest)
      : undefined;
    const entry = main === undefined ? undefined : posix.join(path, main);
    return (entry === undefined ? undefined : asFile(entry) ?? asIndex(entry)) ?? asIndex(path);
  };
  const landed = FOLDER_ONLY.test(specifier) || specifier === named?.[0] ? asFolder(written)
    : asFile(written) ?? asFolder(written);
  return landed === undefined ? undefined : keyed(landed);
}

/**
 * The specifiers of `source` (at `path`) named for its types alone, one per naming: `import
 * type` and `export type` clauses, a type's `import x = require()`, a type's `import("…")`
 * (in a script's JSDoc too) and `/// <reference>`, which `"runs"` leaves out (`LoadQuestion`).
 */
function typeLoads(path: string, source: string): string[] {
  const named = ts.preProcessFile(source, true, true);
  const found = [...named.referencedFiles,
                 ...named.typeReferenceDirectives.filter((each) => isRelative(each.fileName))]
    .map((each) => each.fileName);
  if (!/\b(?:import|export)\s+type\b|\bimport\s*\(/.test(source)) {
    return found;
  }
  const literal = (node: ts.Node | undefined) =>
    node !== undefined && ts.isStringLiteral(node) ? [node.text] : [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) && node.importClause?.isTypeOnly === true)
        || (ts.isExportDeclaration(node) && node.isTypeOnly)) {
      found.push(...literal(node.moduleSpecifier));
    } else if (ts.isImportEqualsDeclaration(node) && node.isTypeOnly
               && ts.isExternalModuleReference(node.moduleReference)) {
      found.push(...literal(node.moduleReference.expression));
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      found.push(...literal(node.argument.literal));
    }
    for (const doc of SCRIPT_DOCS.test(path) ? (node as { jsDoc?: readonly ts.Node[] }).jsDoc
      ?? [] : []) {
      visit(doc);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false,
                            KINDS[posix.extname(path)] ?? ts.ScriptKind.TS));
  return found;
}

/**
 * What a reader of a module's loads asks, defined here; other places may state a case. The rule
 * is about the files a load lands on. `"runs"`: what `pathOf` lands, loads of types alone
 * (`typeLoads`) left out. `"compiles"`: what `pathOf` lands, loads of types alone kept, plus,
 * beside each landed script, the declaration `TYPED_BY` names for it where `has` holds it, and
 * no other file. Whatever the compiler would resolve otherwise is not followed (for example, a
 * `.ts` beside a named `.js`, or a manifest's `types`). A package imported for its types alone
 * is kept or left out the same way, and a `/// <reference types>` naming a package is read by
 * neither question; both keep every other package named and `<computed in …>`.
 */
export type LoadQuestion = "runs" | "compiles";

/** The declaration `"compiles"` adds beside a script (`LoadQuestion`), by its extension. */
const TYPED_BY: Readonly<Record<string, string>> = Object.freeze({
  ".js": ".d.ts", ".jsx": ".d.ts", ".mjs": ".d.mts", ".cjs": ".d.cts",
});

/**
 * What `source`, at `from`, loads, as `asks` asks it (`LoadQuestion`), split as the layer table
 * splits them (`parted`): the files its specifiers name a path to, each where `pathOf` lands it
 * (relative, or naming a workspace by its package), and the packages it names. `root` is the
 * folder, from the repository root, its caller keys files from (`""`, the root itself, or
 * `"platform"`): `from`, each path `has` is asked and each returned.
 */
export function loadsOf(from: string, source: string, has: (path: string) => boolean,
                        root: string, asks: LoadQuestion): { paths: string[]; packages: string[] } {
  const types = asks === "runs" ? typeLoads(from, source) : [];
  const named = specifiers(from, source).filter((specifier) => {
    const at = specifier === null ? -1 : types.indexOf(specifier);
    return at < 0 || types.splice(at, 1).length === 0;
  });
  const { packages, paths, unlanded } = parted(from, named, has, root);
  if (unlanded.length > 0) {
    throw new Error(unlanded.map((specifier) =>
      `${from} loads ${specifier}, which lands on no file`).join("; "));
  }
  const typedBy = (path: string) => {
    const extension = posix.extname(path);
    const declaration = asks === "compiles" && extension in TYPED_BY
      ? `${path.slice(0, -extension.length)}${TYPED_BY[extension]}` : undefined;
    return declaration !== undefined && has(declaration) ? [declaration] : [];
  };
  return { paths: paths.flatMap((path) => [path, ...typedBy(path)]),
           packages: [...packages, ...named.includes(null) ? [`<computed in ${from}>`] : []] };
}

/**
 * What each file of the repository loads, as the cutover's dry run asks it (`dryRun`'s
 * `loads`): none for one `tracks` does not hold; a Python module's by `pythonLoads`; any other's
 * by `loadsOf`, asking `"compiles"` (`LoadQuestion`), since the dry run's checks typecheck the
 * tree it leaves. `files` holds each text.
 */
export function treeLoads(files: ReadonlyMap<string, string>, tracks: (path: string) => boolean):
    (path: string) => string[] {
  return (path) => !tracks(path) ? []
    : path.endsWith(".py") ? pythonLoads(path, files.get(path) ?? "", tracks)
    : loadsOf(path, files.get(path) ?? "", tracks, "", "compiles").paths;
}

/**
 * Each import of `from` (held as `layer`, in workspace `ws`) its layer does not allow, as a
 * violation: `<from> imports <where it lands>`, or the specifier itself where it is no
 * relative path, or a computed module. The cutover layer's files may import one another, and
 * a file that stays may import one of them only where the manifest names that import, by the
 * file `at` (`from`, or the workflow whose inline module `from` is).
 */
function edgeViolations(layer: Layer, layers: readonly Layer[], from: string, ws: string | null,
                        named: readonly (string | null)[], has: (path: string) => boolean,
                        workers: readonly string[], cutover: CutoverLayer, at: string): string[] {
  const goes = isGone(cutover.gone, at);
  const out: string[] = [];
  for (const specifier of named) {
    const to = specifier === null ? null : pathOf(from, specifier, has, "");
    if (specifier === null) {
      if (layer.computed !== true) {
        out.push(`${from} imports a computed module`);
      }
    } else if (to === undefined) {
      out.push(`${from} imports ${specifier}, which lands on no file`);
    } else if (to !== null) {
      const gone = isGone(cutover.gone, to);
      if (goes && gone) {
        continue;
      }
      const sole = importersOf(to);
      if (!mayLand(layer, ws, to, layers, workers)) {
        out.push(`${from} imports ${to}`);
      } else if (sole !== undefined && !sole.includes(from)) {
        out.push(`${from} imports ${to}, which only ${sole.join(" and ")} may import`);
      } else if (gone && !(cutover.entries.get(at) ?? []).includes(to)) {
        out.push(`${from} imports ${to}, which the cutover deletes: name the import on the ` +
                 "file's edit in platform/cutover.json");
      }
    } else if (specifier.startsWith("#")) {
      out.push(`${from} imports ${specifier}, a name its package maps to a path`);
    } else if (!mayImportPackage(layer, ws, specifier)) {
      out.push(`${from} imports ${specifier}`);
    }
  }
  return [...new Set(out)];
}

/**
 * Each name `from` (held as `layer`) takes from a module whose names its layer limits
 * (`Layer.names`) that the layer does not list, and each way it names such a module that
 * takes every name: `<from> imports <name> from <module>`, or `<from> imports all of <module>`.
 */
function nameViolations(layer: Layer, from: string, source: string,
                        has: (path: string) => boolean): string[] {
  const limits = layer.names ?? {};
  if (Object.keys(limits).length === 0) {
    return [];
  }
  const out: string[] = [];
  const all = (to: string) => {
    out.push(`${from} imports all of ${to}`);
  };
  const each = (to: string, names: readonly string[], allowed: readonly string[]) => {
    for (const name of names.filter((one) => !allowed.includes(one))) {
      out.push(`${from} imports ${name} from ${to}`);
    }
  };
  const visit = (node: ts.Node): void => {
    const named = moduleNamed(node);
    const to = named !== undefined && ts.isStringLiteralLike(named)
      ? pathOf(from, named.text, has, "") : null;
    const allowed = typeof to === "string" && Object.hasOwn(limits, to) ? limits[to]! : null;
    if (typeof to === "string" && allowed !== null) {
      if (ts.isImportDeclaration(node)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        if (clause?.name !== undefined
            || (bindings !== undefined && ts.isNamespaceImport(bindings))) {
          all(to);
        } else if (bindings !== undefined) {
          each(to, bindings.elements.map((one) => (one.propertyName ?? one.name).text),
               allowed);
        }
      } else if (ts.isExportDeclaration(node)) {
        const clause = node.exportClause;
        if (clause === undefined || !ts.isNamedExports(clause)) {
          all(to);
        } else {
          each(to, clause.elements.map((one) => (one.propertyName ?? one.name).text),
               allowed);
        }
      } else {
        all(to);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(from, source, ts.ScriptTarget.Latest, false,
                            KINDS[posix.extname(from)] ?? ts.ScriptKind.TS));
  return [...new Set(out)];
}

/** The module `node` names, where it is an import, a re-export, `import()` or `require()`. */
function moduleNamed(node: ts.Node): ts.Expression | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return node.moduleReference.expression;
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return node.argument.literal;
  }
  const loads = ts.isCallExpression(node)
    && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === "require"));
  return loads ? node.arguments[0] : undefined;
}

/** The files alone that may import `to` (`SOLE_IMPORTERS`), or undefined for any other. */
function importersOf(to: string): readonly string[] | undefined {
  return Object.hasOwn(SOLE_IMPORTERS, to) ? SOLE_IMPORTERS[to] : undefined;
}

/** How many modules `source` loads at run time: each `import()` and `require()` it calls. */
function runtimeLoads(path: string, source: string): number {
  if (!/\b(?:import|require)\s*\(/.test(source)) {
    return 0;
  }
  let loads = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      loads++;
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false,
                            KINDS[posix.extname(path)] ?? ts.ScriptKind.TS));
  return loads;
}

/** What each layer's files import, by the workspace each is in (null for one in none). */
type Uses = Map<Layer, Map<string | null, { packages: Set<string>; paths: Set<string> }>>;

/** Records that a file `layer` holds, in `ws`, imports `packages` and lands on `paths`. */
function use(uses: Uses, layer: Layer, ws: string | null, packages: readonly string[],
             paths: readonly string[]): void {
  const byWs = uses.get(layer) ?? new Map();
  uses.set(layer, byWs);
  const its = byWs.get(ws) ?? { packages: new Set<string>(), paths: new Set<string>() };
  byWs.set(ws, its);
  packages.forEach((each) => its.packages.add(each));
  paths.forEach((each) => its.paths.add(each));
}

/**
 * What `named`, imported from `from`, names: its packages, the paths it lands on, and each
 * specifier of a path that lands on no file, keyed from `root` (`pathOf`).
 */
function parted(from: string, named: readonly (string | null)[], has: (path: string) => boolean,
                root: string): { packages: string[]; paths: string[]; unlanded: string[] } {
  const packages: string[] = [];
  const paths: string[] = [];
  const unlanded: string[] = [];
  for (const specifier of named) {
    const to = specifier === null ? null : pathOf(from, specifier, has, root);
    if (to === undefined) {
      unlanded.push(specifier!);
    } else if (to !== null) {
      paths.push(to);
    } else if (specifier !== null) {
      packages.push(specifier);
    }
  }
  return { packages, paths, unlanded };
}

/** `pattern` with each `{a,b}` taken apart: one pattern for each of its alternatives. */
function alternatives(pattern: string): string[] {
  const brace = /\{([^}]*)\}/.exec(pattern);
  return brace === null ? [pattern] : brace[1]!.split(",").flatMap((one) => alternatives(
    pattern.slice(0, brace.index) + one + pattern.slice(brace.index + brace[0].length)));
}

/**
 * `may` without each whole run of a shared list (`SHARED`), as a spread writes it: the
 * entries the layer chose itself. A lone entry that matches one of a shared list's is its own.
 */
function ownPaths(may: readonly string[]): string[] {
  const own = [...may];
  for (const list of SHARED) {
    for (let at = 0; at + list.length <= own.length;) {
      if (list.every((each, i) => own[at + i] === each)) {
        own.splice(at, list.length);
      } else {
        at++;
      }
    }
  }
  return own;
}

/** The patterns of `patterns` that allow: each alternative of each, but a `!` one's. */
const allowing = (patterns: readonly string[]) =>
  patterns.filter((each) => !each.startsWith("!")).flatMap(alternatives);

/**
 * Each allowance of `layers` that `uses` shows unused: a package a layer lists that none of
 * its files imports (the name or a subpath), a path of its own `may` that none lands on (but
 * the shared lists', `SHARED`), and of its `also`, a key that is no Worker, or a package or a
 * path that none of that Worker's files imports, or that its layer already allows them. A
 * `{a,b}` path is held per alternative; a `!` one allows nothing, so it is held to nothing.
 * A layer's entries are held to its own files alone: a test that `inherits` them uses none.
 */
function unusedAllowances(layers: readonly Layer[], uses: Uses,
                          workers: readonly string[]): string[] {
  const out: string[] = [];
  for (const layer of layers) {
    const byWs = [...uses.get(layer) ?? []];
    const imports = (name: string) => byWs.some(([_ws, its]) =>
      [...its.packages].some((specifier) => namesPackage(name, specifier)));
    if (!("unlisted" in layer.packages)) {
      for (const name of layer.packages.filter((each) => !imports(each))) {
        out.push(`${layer.name} lists ${name}, which none of its files imports`);
      }
    }
    for (const pattern of allowing(ownPaths(layer.may))) {
      if (!byWs.some(([ws, its]) => [...its.paths].some((to) =>
        within([pattern], to, ws, boundWorker(layer, ws), workers)))) {
        out.push(`${layer.name} may import ${pattern}, which none of its files imports`);
      }
    }
    for (const [worker, also] of Object.entries(layer.also ?? {})) {
      if (!workers.includes(worker)) {
        out.push(`${layer.name} names ${worker} in also, which is no Worker`);
        continue;
      }
      const its = byWs.filter(([ws]) => boundWorker(layer, ws) === worker)
        .map(([_ws, each]) => each);
      // What `also` names is used where it allows an import its layer alone would not.
      const held = (what: string, used: readonly string[],
                    layerAllows: (one: string) => boolean) =>
        used.length === 0 ? [`${what}, which none of its files imports`]
          : used.every(layerAllows) ? [`${what}, which its layer allows already`] : [];
      for (const name of also.packages ?? []) {
        out.push(...held(`${layer.name} lists ${name} for ${worker}`,
                         its.flatMap((each) => [...each.packages])
                           .filter((specifier) => namesPackage(name, specifier)),
                         (specifier) => packagesAllow(layer, specifier)));
      }
      for (const pattern of allowing(also.may ?? [])) {
        out.push(...held(`${layer.name} lets ${worker} import ${pattern}`,
                         its.flatMap((each) => [...each.paths])
                           .filter((to) => within([pattern], to, worker, worker, workers)),
                         (to) => within(layer.may, to, worker, worker, workers)));
      }
    }
  }
  return out;
}

/**
 * What the layer table finds over a set of files: files in no layer or two, allowances no file
 * uses, and violations.
 */
export interface LayerReport {
  /** Each file in no layer, or in more than one: the table's own error, never owed. */
  readonly unplaced: readonly string[];
  /**
   * Each allowance no file uses (`unusedAllowances`): the table's own error, never owed. Only a
   * set that holds every file a layer holds can show one, so it is read over the whole tree.
   */
  readonly unused: readonly string[];
  /** Each import a layer does not allow, by the workspace that owes it. */
  readonly violations: readonly Found[];
}

export interface LayerInputs {
  /** The scripts, by path from the repository root, with their text. */
  readonly files: ReadonlyMap<string, string>;
  /** The workflows, by path from the repository root, with their text. */
  readonly workflows?: ReadonlyMap<string, string>;
  readonly layers?: readonly Layer[];
  readonly inline?: Layer;
  readonly workers?: readonly string[];
  readonly cutover?: CutoverLayer;
}

/**
 * Every file of `files` in exactly one layer, and every import of each, and of each workflow's
 * inline modules, where its layer may import; and every allowance of the table used. A file's
 * violation is owed by its workspace (`scripts` for the repository's scripts, which owe
 * nothing), and a workflow's by the ci workspace, whose guard reads the workflows.
 */
export function layerProblems(inputs: LayerInputs): LayerReport {
  const { files, workflows = new Map<string, string>(), layers = LAYERS, inline = INLINE,
          workers = workerFolders(), cutover = cutoverLayer() } = inputs;
  const has = (path: string) => files.has(path) || isFile(join(REPO, path));
  const unplaced: string[] = [];
  const violations: Found[] = [];
  const uses: Uses = new Map();
  for (const [path, source] of files) {
    const placed = layersOf(path, layers, workers);
    if (placed.length !== 1) {
      unplaced.push(placed.length === 0 ? `${path} is in no layer`
        : `${path} is in ${placed.length} layers: ${placed.map((each) => each.name).join(", ")}`);
      continue;
    }
    const ws = workspaceOf(path);
    const named = specifiers(path, source);
    const { packages, paths } = parted(path, named, has, "");
    use(uses, placed[0]!, ws, packages, paths);
    for (const what of edgeViolations(placed[0]!, layers, path, ws, named, has, workers,
                                      cutover, path)) {
      violations.push({ workspace: ws ?? path.split("/")[0]!, what });
    }
    for (const what of nameViolations(placed[0]!, path, source, has)) {
      violations.push({ workspace: ws ?? path.split("/")[0]!, what });
    }
    if (placed[0]!.eager === true && runtimeLoads(path, source) > 0) {
      violations.push({ workspace: ws ?? path.split("/")[0]!,
                        what: `${path} loads a module at run time, by import() or require()` });
    }
  }
  for (const [path, text] of workflows) {
    if (!within(inline.files, path, null, null, workers)) {
      unplaced.push(`${path} is no workflow`);
      continue;
    }
    const found = new Set<string>();
    for (const { dir, code } of inlineImports(text)) {
      // A path rooted at an expression (`$GITHUB_WORKSPACE/…`) is held from the root.
      const named = specifiers("inline.ts", code);
      const rooted = named.map((each) => (each === null ? null : ROOTED.exec(each)?.[1]));
      for (const [from, held] of [
        [posix.join(dir, "[inline]"), named.filter((_each, at) => rooted[at] == null)],
        ["[inline]", rooted.filter((each) => each != null).map((each) => `./${each}`)],
      ] as const) {
        const { packages, paths } = parted(from, held, has, "");
        use(uses, inline, null, packages, paths);
        for (const what of edgeViolations(inline, layers, from, null, held, has, workers,
                                          cutover, path)) {
          found.add(`${path}${what.slice(from.length)}`);
        }
      }
    }
    violations.push(...[...found].map((what) => ({ workspace: "ci", what })));
  }
  return { unplaced, unused: unusedAllowances([...layers, inline], uses, workers), violations };
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The modules a workflow's or a composite action's steps name inline, each with the folder
 * its step runs in, from the repository root (the step's `working-directory`, else its job's
 * or the workflow's default): what a step evaluates (`node -e`, `--eval`, `-p`, `--print`),
 * its shell quoting undone, and each module its text names by a path, however it is run.
 */
export function inlineImports(text: string): { dir: string; code: string }[] {
  // The workflow YAML is untyped data, read field by field.
  type Data = any;  // eslint-disable-line @typescript-eslint/no-explicit-any
  const data = parseYaml(text) as Data;
  const found: { dir: string; code: string }[] = [];
  const named = (value: unknown) => (typeof value === "string" ? value : undefined);
  const evals = /(?:^|\s)(?:-e|--eval|-p|--print)(?:\s|\\\n)+("(?:[^"\\]|\\[\s\S])*"|'[^']*')/g;
  // A module a step names by a relative path, in any text it runs: `--eval=`, `-pe`, a
  // here-document, `shell: node`, a script of `actions/github-script`.
  const paths = /\b(?:from|import|require)\b[\s(]*\\?["'`](\.{1,2}\/[^"'`\\\s]+)/g;
  // And by a path that is absolute or rooted at an expression (`$X/…`, `${{ … }}/…`), where
  // it names a script or a data file: a shell command of the same words names neither.
  const rooted =
    /\b(?:from|import|require)\b[\s(]*\\?["'`]([/$](?:\{\{[^}]*\}\}|[^"'`\\\s])+\.(?:[cm]?[jt]s|json))["'`\\]/g;
  // A composite action's steps run in the caller's folder, as a workflow's do.
  const jobs = [...Object.values<Data>(data?.jobs ?? {}),
                ...(data?.runs === undefined ? [] : [data.runs])];
  for (const job of jobs) {
    for (const step of (job?.steps ?? []) as Data[]) {
      const texts = [step?.run, step?.with?.script]
        .filter((each): each is string => typeof each === "string");
      const dir = posix.normalize(named(step?.["working-directory"])
        ?? named(job?.defaults?.run?.["working-directory"])
        ?? named(data?.defaults?.run?.["working-directory"]) ?? ".");
      for (const text of texts) {
        for (const match of text.matchAll(evals)) {
          const quoted = match[1]!;
          const code = quoted.startsWith("'") ? quoted.slice(1, -1)
            : quoted.slice(1, -1).replace(/\\\n/g, "").replace(/\\(["\\$`])/g, "$1");
          found.push({ dir: dir === "." ? "" : dir, code });
        }
        const pathed = [...text.matchAll(paths), ...text.matchAll(rooted)]
          .map((match) => match[1]!);
        if (pathed.length) {
          found.push({ dir: dir === "." ? "" : dir,
                       code: pathed.map((each) => `import ${JSON.stringify(each)};`).join("\n") });
        }
      }
    }
  }
  return found;
}

/** Every path under `platform/` and `scripts/` git tracks, or does not ignore. */
function listed(): string[] {
  return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard",
                              "--", "platform", "scripts"],
                      { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter((path) => path !== "").sort();
}

/**
 * Every script under `platform/` and `scripts/`, by path from the repository root, with its
 * text: what git tracks, and any new file it does not ignore (dependencies and builds are).
 */
export function repoScripts(): Map<string, string> {
  return new Map(listed().filter((path) => SCRIPT.test(path) && isFile(join(REPO, path)))
    .map((path) => [path, readFileSync(join(REPO, path), "utf8")] as const));
}

/**
 * Every symbolic link under `platform/` and `scripts/`: a link is a file, or a folder, of
 * another path, which the table would hold by the link's own.
 */
export function repoLinks(): string[] {
  return listed().filter((path) => lstatSync(join(REPO, path), { throwIfNoEntry: false })
    ?.isSymbolicLink() === true);
}
