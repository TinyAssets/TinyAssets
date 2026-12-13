/**
 * The binder is the only binder (research checklist 1, 6, 17).
 *
 * - `getByName` appears only in `doors/src/binder.ts`, across every Worker's source, but
 *   where a Worker names its own classes' objects, each place stated in its own rules
 *   (`OWN_OBJECTS`, its `guards/rules.ts`: a source and the namespaces it names), and no
 *   source names another way to an object id (`idFromName`, `idFromString`, `newUniqueId`).
 *   The owner's object names no object at all.
 * - A `Binding` is built only there: no other doors source writes an object literal with
 *   a `caller`. The binder writes one only in its top-level `built`, which derives it (its
 *   owner's, or the platform's at its two kinds), and every `binding` it hands with a `stub`
 *   is a `built` call, a given one built again (`rebound`, `withAccount`, `bindSignOut`);
 *   the stub it hands with no binding serves only the doors that take none (`Unbound`, a
 *   type).
 * - A stub is never parted from the binding it came with: each mention of one, in every doors
 *   source, calls a door with its own binding (`P.stub.door(P.binding)`, or `stub` and
 *   `binding` declared in one pattern, each name resolved by the compiler's checker, so a
 *   loop's or a `catch` clause's own `binding` is no pair's), calls a door that takes none,
 *   fetches a socket request built from its `Bound`, or hands the `Bound` on whole; and no
 *   source but the binder writes a `binding` or `stub` field, and none writes a `binding` or
 *   `stub` again (an assignment, a loop's head, a destructuring target) or reads one by a
 *   string. So every
 *   binding a door is given is one `built` made, and no binding names a second owner:
 *   cross-owner traffic is the postmaster's alone (ADR-032 d2; `postmaster.md`).
 * - Only `session.ts` reads the `Cookie` header, and only `directory.ts` touches the
 *   directory, whose keys hold no cookie or session hash.
 * - Only `connect.ts` reaches the gateway (`GATEWAY`), so a pasted key or an OAuth code
 *   has one path, to the gateway's connect entrypoint; only `egress.ts` reaches its egress
 *   entrypoint (`EGRESS`), so a blob the owner's object handed out is forwarded on one path;
 *   only `file-bytes.ts` reaches the files Worker (`FILES`), the file door's bytes (an
 *   upload's, and the cutover import's); only `operator.ts` reaches its locate
 *   (`FILES_LOCATE`), the operator channel's `restore.locate`; and only `import/` reaches the
 *   import window's bucket and queue (`IMPORT_STAGING`, `IMPORTS`).
 * - Consent is never remembered: no source names `remember` or `isConsentRemembered`.
 *
 * A tripwire for our own code, read from the syntax tree, not proof against deliberate
 * evasion.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ruleLists } from "../../ci/kit/owed";
import { envFile, parse, reporter, workerSources } from "../../ci/kit/sources";

import { UNBOUND_DOORS } from "../../contract/src/doors";

import { IMPORT_WINDOW as WINDOW } from "./rules";

const BINDER = "doors/src/binder.ts";
/** The doors' generated env, which declares every binding and reaches none. */
const ENV = envFile("doors");
/** The owner's object, which names no object. */
const OWNER_DO = "owner/src/owner-do.ts";
/**
 * Where each Worker names its own classes' objects, by source, as its rules state it, and
 * nothing else: what a source names `getByName` on there.
 */
const OWN_OBJECTS: ReadonlyMap<string, readonly string[]> = new Map([
  ...(await ruleLists<Readonly<Record<string, readonly string[]>>>("OWN_OBJECTS")).entries()]
  .flatMap(([workspace, own]) => Object.entries(own)
    .filter(([path]) => path.startsWith(`${workspace}/src/`))));
/** The codemode Worker's entry, which names its own class's objects and nothing else. */
const CODEMODE_ENTRY = "codemode/src/index.ts";
const SESSION = "doors/src/session.ts";
const DIRECTORY = "doors/src/directory.ts";
const CONNECT = "doors/src/connect.ts";
const EGRESS = "doors/src/egress.ts";
const FILE_BYTES = "doors/src/file-bytes.ts";
const OPERATOR = "doors/src/operator.ts";
const IMPORT = "doors/src/import/";
const IMPORT_WINDOW: ReadonlySet<string> = new Set(Object.values(WINDOW));
/**
 * The generated queue names (`contract/src/queue-names.ts`), keyed by each queue's producer
 * binding: a name read there (`QUEUES.IMPORTS`, the doors' queue dispatch) reaches no binding.
 */
const QUEUE_NAMES = "QUEUES";
const QUEUES_IMPORT = 'import { QUEUES } from "../../contract/src/queue-names";\n';
const OBJECT_IDS = new Set(["idFromName", "idFromString", "newUniqueId"]);
const REMEMBERING = new Set(["remember", "isConsentRemembered"]);

/**
 * Whether `file` names `QUEUES` only as the generated table it imports, so `QUEUES.<binding>`
 * there is a name: a `QUEUES` declared any other way (`const QUEUES = env`) may be a binding.
 */
function queueNamesOf(file: ts.SourceFile): boolean {
  let imported = false;
  let other = false;
  const visit = (node: ts.Node): void => {
    const at = node.parent as { name?: ts.Node } | undefined;
    if (ts.isIdentifier(node) && node.text === QUEUE_NAMES && at?.name === node
        && !ts.isPropertyAccessExpression(node.parent)) {
      const spec = node.parent;
      const from = ts.isImportSpecifier(spec) && spec.propertyName === undefined
        ? (spec.parent.parent.parent.moduleSpecifier as ts.StringLiteral).text : "";
      if (from.endsWith("/contract/src/queue-names")) {
        imported = true;
      } else {
        other = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return imported && !other;
}

function nameOf(node: ts.Node): string | null {
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || ts.isStringLiteralLike(node)) {
    return node.text;
  }
  if (ts.isComputedPropertyName(node) && ts.isStringLiteralLike(node.expression)) {
    return node.expression.text;
  }
  return null;
}

/** The binder's one function that writes a binding's caller, from its owner. */
const BUILT = "built";

/** Whether `node` is in the binder's top-level function declaration `built`. */
function inBuilt(node: ts.Node): boolean {
  let at = node;
  while (at.parent !== undefined && !ts.isSourceFile(at.parent)) {
    at = at.parent;
  }
  return ts.isFunctionDeclaration(at) && at.name?.text === BUILT;
}

/** `node` with its `as`, `satisfies`, `!` and parentheses taken off. */
function bare(node: ts.Expression): ts.Expression {
  return ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
    || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)
    ? bare(node.expression) : node;
}

/** The socket requests a stub's `fetch` takes, each built from the `Bound` it names first. */
const SOCKET_REQUESTS = new Set(["socketRequest", "deviceSocketRequest"]);
/** A `Bound`'s two fields, which no doors source parts. */
const PAIR = new Set(["binding", "stub"]);

/** `node` with each parent that wraps it in `as`, `satisfies`, `!` or parentheses. */
function wrapped(node: ts.Node): ts.Node {
  const at = node.parent;
  return (ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isNonNullExpression(at)
    || ts.isParenthesizedExpression(at)) && at.expression === node ? wrapped(at) : node;
}

/**
 * `source` as the one file of a program of its own, its names resolved by the compiler's own
 * checker, as the language resolves them (a loop's head, a `catch` clause, a shadowing block),
 * with no library and no imports read: a name declared in the file is all the rule asks of it.
 */
function checked(fileName: string, source: string):
    { file: ts.SourceFile; checker: ts.TypeChecker } {
  const file = parse(fileName, source);
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, types: [], allowJs: true };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (name) => (name.endsWith(fileName) ? file : undefined);
  host.fileExists = (name) => name.endsWith(fileName);
  host.readFile = (name) => (name.endsWith(fileName) ? source : undefined);
  const program = ts.createProgram([fileName], options, host);
  if (program.getSourceFile(fileName) !== file) {
    throw new Error(`${fileName}: the checker's program does not hold the file it was given`);
  }
  return { file, checker: program.getTypeChecker() };
}

/** Whether `pattern` takes `binding` and `stub` both, each as itself, with no default. */
function pairs(pattern: ts.ObjectBindingPattern): boolean {
  const plain = (name: string) => pattern.elements.some((element) =>
    element.propertyName === undefined && element.initializer === undefined
    && element.dotDotDotToken === undefined && ts.isIdentifier(element.name)
    && element.name.text === name);
  return plain("binding") && plain("stub");
}

/**
 * The `Bound` that a mention of `binding` or `stub` came in: the text `P` of `P.binding` or
 * `P.stub`, or the pattern a bare one was declared in beside the other, as the checker
 * resolves the name; null for any other (a loop's or a `catch` clause's own, a parameter).
 */
function pairOf(node: ts.Expression, checker: ts.TypeChecker): ts.Node | string | null {
  const at = bare(node);
  if (ts.isPropertyAccessExpression(at) && PAIR.has(at.name.text)) {
    return at.expression.getText();
  }
  if (!ts.isIdentifier(at) || !PAIR.has(at.text)) {
    return null;
  }
  const symbol = ts.isShorthandPropertyAssignment(at.parent) && at.parent.name === at
    ? checker.getShorthandAssignmentValueSymbol(at.parent) : checker.getSymbolAtLocation(at);
  const [declaration, ...more] = symbol?.declarations ?? [];
  return declaration !== undefined && more.length === 0 && ts.isBindingElement(declaration)
    && ts.isObjectBindingPattern(declaration.parent) && pairs(declaration.parent)
    ? declaration.parent : null;
}

/**
 * Whether a stub, `ref` (a bare `stub` or `P.stub`), only calls one of its doors with its own
 * binding: `ref.<door>(binding)` or `ref[door](binding)`, a door that takes none
 * (`UNBOUND_DOORS`), or `ref.fetch(socketRequest(P, ...))`.
 */
function calledPaired(ref: ts.Expression, checker: ts.TypeChecker): boolean {
  const pair = pairOf(ref, checker);
  const base = wrapped(ref);
  const callee = base.parent;
  if (pair === null
      || !(ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee))
      || callee.expression !== base || !ts.isCallExpression(callee.parent)
      || callee.parent.expression !== callee) {
    return false;
  }
  const door = ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
  const first = callee.parent.arguments[0];
  if (door !== null && UNBOUND_DOORS.includes(door)) {
    return true;
  }
  if (first === undefined) {
    return false;
  }
  const given = bare(first);
  if (door === "fetch") {
    return ts.isCallExpression(given) && ts.isIdentifier(given.expression)
      && SOCKET_REQUESTS.has(given.expression.text) && given.arguments[0] !== undefined
      && bare(given.arguments[0]).getText() === pair;
  }
  const name = ts.isPropertyAccessExpression(given) ? given.name.text
    : ts.isIdentifier(given) ? given.text : null;
  return name === "binding" && pairOf(given, checker) === pair;
}

/** Whether `literal` hands on a `Bound` whole, `{ binding, stub }`, from one pattern. */
function handedWhole(literal: ts.ObjectLiteralExpression, checker: ts.TypeChecker): boolean {
  const shorthand = (name: string) => literal.properties.find((property) =>
    ts.isShorthandPropertyAssignment(property) && property.name.text === name) as
    ts.ShorthandPropertyAssignment | undefined;
  const binding = shorthand("binding");
  const stub = shorthand("stub");
  const named = literal.properties.filter((property) =>
    property.name !== undefined && PAIR.has(nameOf(property.name) ?? ""));
  return binding !== undefined && stub !== undefined && named.length === 2
    && pairOf(binding.name, checker) !== null
    && pairOf(binding.name, checker) === pairOf(stub.name, checker);
}

/**
 * Whether this mention of `stub` parts a stub from the binding it came with: it may only call
 * a door with that binding (`calledPaired`), be destructured beside it, or be handed on whole
 * (`handedWhole`); the binder alone makes one, beside a `built` binding (`handable`) or with
 * none (`Unbound`). A type's field, or a type read from a stub (`typeof stub.fileRead`), holds
 * nothing.
 */
function parts(node: ts.Identifier, binder: boolean, checker: ts.TypeChecker): boolean {
  const at = node.parent;
  if (ts.isPropertySignature(at) || ts.isQualifiedName(at) || ts.isTypeQueryNode(at)) {
    return false;
  }
  if (ts.isPropertyAccessExpression(at) && at.name === node) {
    return !calledPaired(at, checker);
  }
  if (ts.isBindingElement(at)) {
    return at.propertyName !== undefined || !ts.isObjectBindingPattern(at.parent)
      || !pairs(at.parent);
  }
  if (ts.isShorthandPropertyAssignment(at)) {
    return !binder && !handedWhole(at.parent, checker);
  }
  if (ts.isPropertyAssignment(at) && at.name === node) {
    return !binder;
  }
  return !calledPaired(node, checker);
}

/**
 * Whether `node` is written: an assignment's target (`binding = ...`, `P.stub ??= ...`), a
 * `for...of` or `for...in` head's (`for (binding of ...)`), an increment's, or a part of a
 * destructuring target (`({ binding } = ...)`, `[stub] = ...`).
 */
function written(node: ts.Node): boolean {
  const at = node.parent;
  if (ts.isParenthesizedExpression(at) || ts.isNonNullExpression(at) || ts.isAsExpression(at)
      || ts.isSatisfiesExpression(at) || ts.isArrayLiteralExpression(at)
      || ts.isSpreadElement(at) || ts.isSpreadAssignment(at)
      || ts.isShorthandPropertyAssignment(at)) {
    return written(at);
  }
  if (ts.isPropertyAssignment(at)) {
    return at.initializer === node && written(at);
  }
  if (ts.isObjectLiteralExpression(at)) {
    return written(at);
  }
  if (ts.isBinaryExpression(at)) {
    return at.left === node && at.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && at.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
  }
  if (ts.isForOfStatement(at) || ts.isForInStatement(at)) {
    return at.initializer === node;
  }
  return (ts.isPrefixUnaryExpression(at) || ts.isPostfixUnaryExpression(at))
    && (at.operator === ts.SyntaxKind.PlusPlusToken
        || at.operator === ts.SyntaxKind.MinusMinusToken);
}

/** Whether the `binding` an object literal's property hands is a `built(...)` call. */
function handable(property: ts.ObjectLiteralElementLike): boolean {
  const value = ts.isPropertyAssignment(property) ? bare(property.initializer) : null;
  return value !== null && ts.isCallExpression(value) && ts.isIdentifier(value.expression)
    && value.expression.text === BUILT;
}

/** Each way `source` breaks the binder's rules, as `file:line: what`. */
export function binderProblems(fileName: string, source: string): string[] {
  const { file, checker } = checked(fileName, source);
  const problems: string[] = [];
  const report = reporter(file, problems);
  const doors = fileName.startsWith("doors/src/");
  const queueNames = queueNamesOf(file);
  const visit = (node: ts.Node): void => {
    const name = nameOf(node);
    const on = name === "getByName" && ts.isPropertyAccessExpression(node.parent)
      && node.parent.name === node ? node.parent.expression.getText(file) : null;
    if (name === "getByName" && fileName !== BINDER
        && !(on !== null && (OWN_OBJECTS.get(fileName) ?? []).includes(on))) {
      report(node, "names getByName outside the binder");
    }
    if (name !== null && OBJECT_IDS.has(name)) {
      report(node, `names ${name}, another way to an object`);
    }
    if (doors && name !== null && REMEMBERING.has(name)) {
      report(node, `names ${name}: consent is never remembered`);
    }
    if (doors && ts.isStringLiteralLike(node) && /^cookie$/i.test(node.text)
        && fileName !== SESSION) {
      report(node, "reads the Cookie header outside session.ts");
    }
    if (doors && ts.isIdentifier(node) && node.text === "DIRECTORY" && fileName !== DIRECTORY
        && fileName !== ENV) {
      report(node, "touches the directory outside directory.ts");
    }
    if (doors && ts.isIdentifier(node) && node.text === "GATEWAY" && fileName !== CONNECT
        && fileName !== ENV) {
      report(node, "reaches the gateway outside connect.ts");
    }
    if (doors && ts.isIdentifier(node) && node.text === "FILES" && fileName !== FILE_BYTES
        && fileName !== ENV) {
      report(node, "reaches the files Worker outside file-bytes.ts");
    }
    if (doors && ts.isIdentifier(node) && node.text === "FILES_LOCATE" && fileName !== OPERATOR
        && fileName !== ENV) {
      report(node, "reaches the files Worker's locate outside operator.ts");
    }
    if (doors && ts.isIdentifier(node) && IMPORT_WINDOW.has(node.text)
        && !fileName.startsWith(IMPORT) && fileName !== ENV
        && !(queueNames && ts.isPropertyAccessExpression(node.parent)
             && node.parent.name === node
             && node.parent.expression.getText(file) === QUEUE_NAMES)) {
      report(node, `reaches the import window's ${node.text} outside import/`);
    }
    if (doors && ts.isIdentifier(node) && node.text === "EGRESS" && fileName !== EGRESS
        && fileName !== ENV) {
      report(node, "forwards egress outside egress.ts");
    }
    if (doors && ts.isObjectLiteralExpression(node)
        && node.properties.some((p) => p.name !== undefined && nameOf(p.name) === "caller")) {
      if (fileName !== BINDER) {
        report(node, "builds a binding outside the binder");
      } else if (!inBuilt(node)) {
        report(node, `names a caller outside ${BUILT}: only the postmaster names a second owner`);
      }
    }
    if (doors && ts.isIdentifier(node) && node.text === "stub"
        && parts(node, fileName === BINDER, checker)) {
      report(node, "parts a stub from the binding it came with: only the postmaster names a " +
             "second owner");
    }
    if (doors && fileName !== BINDER && ts.isObjectLiteralExpression(node)
        && node.properties.some((p) => p.name !== undefined && nameOf(p.name) === "binding")
        && !handedWhole(node, checker)) {
      report(node, "hands a binding outside the binder: only the postmaster names a second owner");
    }
    if (doors && ((ts.isIdentifier(node) && PAIR.has(node.text)
                   && written(ts.isPropertyAccessExpression(node.parent)
                              && node.parent.name === node ? node.parent : node))
        || (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
            && PAIR.has(node.argumentExpression.text)))) {
      report(node, "rewrites or reads a Bound's field around the rule: only the postmaster " +
             "names a second owner");
    }
    if (fileName === BINDER && ts.isObjectLiteralExpression(node)
        && node.properties.some((p) => p.name !== undefined && nameOf(p.name) === "stub")) {
      for (const property of node.properties) {
        if (property.name !== undefined && nameOf(property.name) === "binding"
            && !handable(property)) {
          report(property, `hands a binding that is no ${BUILT} call: ` +
                 "only the postmaster names a second owner");
        }
      }
    }
    if (doors && ts.isStringLiteralLike(node) && /session|cookie/i.test(node.text)
        && /^[a-z]:/.test(node.text)) {
      report(node, "a directory key for a session or cookie");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return problems;
}

describe("binder guard", () => {
  it("finds the binder alone binding, in every Worker's source", () => {
    const sources = workerSources();
    expect([...sources.keys()]).toContain(BINDER);
    expect([...sources].flatMap(([path, source]) => binderProblems(path, source))).toEqual([]);
  });

  it("finds getByName in the binder", () => {
    expect(workerSources().get(BINDER)).toContain("getByName");
  });

  it("takes each Worker's own objects from its own rules, for its own sources alone", () => {
    expect([...OWN_OBJECTS]).toEqual([
      [CODEMODE_ENTRY, ["this.env.CODEMODE"]],
      ["sandbox/src/index.ts", ["this.env.SANDBOXES", "this.env.SLOTS"]],
      ["sandbox/src/control.ts", ["this.env.SANDBOXES", "this.env.SLOTS"]]]);
  });

  it.each([
    ["doors/src/mcp.ts", "export const f = (env: any) => env.OWNER.getByName('alice');"],
    ["doors/src/mcp.ts", "export const f = (env: any) => env.OWNER['getByName']('alice');"],
    ["owner/src/owner-do.ts", "export const f = (ns: any) => ns.getByName('bob');"],
    [OWNER_DO, "export const f = (env: any) => env.STORES.getByName('x');"],
    [OWNER_DO, "export const f = (env: any) => env.OWNER.getByName('bob');"],
    ["doors/src/binder.ts", "export const f = (ns: any) => ns.get(ns.idFromName('bob'));"],
    ["doors/src/app.ts", "export const b = { owner: 'a', caller: 'a', origin: null };"],
    // A caller the binder writes but in `built`, which derives it: a second owner named.
    ["doors/src/binder.ts", "export const b = { owner: 'a', caller: 'b', origin: null };"],
    ["doors/src/binder.ts", "export const f = (owner: string) => ({ owner, caller: owner });"],
    ["doors/src/binder.ts", "export const b = { ['caller']: 'b' };"],
    ["doors/src/app.ts", "export const b = { owner: 'a', ['caller']: 'b' };"],
    ["doors/src/binder.ts",
     "export function f(o: string) { function built() { return { owner: o, caller: 'b' }; } }"],
    // A binding handed that is neither a `built` call nor a given one: a visit, written plainly.
    ["doors/src/binder.ts", "export function bindVisit(env: any, { binding }: any, host: string)" +
     " { return { binding: { ...binding, owner: host }, stub: env.OWNER.getByName(host) }; }"],
    ["doors/src/binder.ts",
     "export function f(b: any, stub: any) " +
     "{ const binding = { ...b }; return { binding, stub }; }"],
    ["doors/src/binder.ts", "export const f = (b: any, stub: any) => ({ ['binding']: b, stub });"],
    // A given binding handed on with a fresh stub: the stub follows whatever owner it names.
    ["doors/src/binder.ts", "export function rebound(env: any, { binding }: any) " +
     "{ return { binding, stub: env.OWNER.getByName(binding.owner) }; }"],
    ["doors/src/binder.ts",
     "export function f({ binding, stub }: any) { return { binding, stub }; }"],
    // A stub parted from the binding it came with: a door given another, the stub held apart.
    ["doors/src/app.ts", "export const f = (env: any, b: any) => bindPlatformFor(env, 'host')" +
     ".stub.collectionWrite({ ...b, owner: 'host' }, {});"],
    ["doors/src/app.ts", "export const f = ({ binding, stub }: any) =>" +
     " stub.collectionWrite({ ...binding, owner: 'host' }, {});"],
    ["doors/src/app.ts",
     "export const f = ({ stub }: any, { binding }: any) => stub.collectionWrite(binding, {});"],
    ["doors/src/app.ts",
     "export const f = (a: any, b: any) => a.stub.collectionWrite(b.binding, {});"],
    ["doors/src/app.ts", "export const f = (b: any) =>" +
     " { const s = b.stub; return s.collectionWrite(b.binding, {}); };"],
    ["doors/src/app.ts",
     "export const f = ({ binding, stub: s }: any) => s.collectionWrite(binding, {});"],
    ["doors/src/app.ts",
     "export const f = ({ binding = b, stub }: any) => stub.collectionWrite(binding, {});"],
    ["doors/src/app.ts", "export function f({ binding, stub }: any, host: string) {" +
     " binding = { ...binding, owner: host }; return stub.collectionWrite(binding, {}); }"],
    ["doors/src/app.ts",
     "export const f = (b: any) => b['stub'].collectionWrite(b['binding'], {});"],
    ["doors/src/app.ts", "export const f = (env: any, b: any, host: string) =>" +
     " mintKey(env, { ...b, binding: { ...b.binding, owner: host } }, {});"],
    ["doors/src/app.ts", "export const f = (b: any, x: any, s: any) =>" +
     " callDoor({ binding: x, stub: b.stub }, 'collectionWrite', {}, s);"],
    ["doors/src/tools.ts", "export const f = (stub: any, binding: any) => stub.fileStat(binding);"],
    // A name the language resolves to a nearer declaration, or a pair's binding written again.
    ["doors/src/app.ts", "export async function visit(env: DoorsEnv, mine: Bound, host: string," +
     " row: unknown) { const { binding, stub } = bindPlatformFor(env, host);" +
     " for (const binding of [{ ...mine.binding, owner: host }]) {" +
     " await stub.collectionWrite(binding, row); } }"],
    ["doors/src/app.ts", "export async function f(b: any, forged: any) {" +
     " const { binding, stub } = b; try { throw forged; }" +
     " catch (binding) { await stub.collectionWrite(binding, {}); } }"],
    ["doors/src/app.ts", "export async function f(env: any, forged: any[]) {" +
     " let { binding, stub } = bindPlatformFor(env, 'h');" +
     " for (binding of forged) { await stub.collectionWrite(binding, {}); } }"],
    ["doors/src/app.ts", "export async function f(b: any, forged: any) {" +
     " let { binding, stub } = b; ({ binding } = forged);" +
     " await stub.collectionWrite(binding, {}); }"],
    ["doors/src/app.ts", "export const f = (r: Request) => r.headers.get('Cookie');"],
    ["doors/src/app.ts", "export const f = (r: Request) => r.headers.get('cookie');"],
    ["doors/src/authorize.ts", "export const f = (o: any) => o.approveConsent(r, h, { remember });"],
    ["doors/src/authorize.ts", "export const f = (o: any) => o.isConsentRemembered(r, a, x);"],
    ["doors/src/app.ts", "export const f = (env: any) => env.DIRECTORY.put('k:x', 'y');"],
    ["doors/src/directory.ts", "export const k = 's:session';"],
    ["doors/src/app.ts", "export const f = (env: any) => env.GATEWAY.seal('a', 'c', 1, 'k', {});"],
    ["doors/src/binder.ts", "export const f = ({ GATEWAY }: any) => GATEWAY;"],
    ["doors/src/connect.ts", "export const f = (env: any) => env.EGRESS.forward('a', 'c', 1, 'b', r);"],
    ["doors/src/sandbox.ts", "export const f = ({ EGRESS }: any) => EGRESS;"],
    ["doors/src/ring.ts", "export const f = (env: any) => env.IMPORT_STAGING.get('k');"],
    ["doors/src/erase.ts", "export const f = (env: any) => env.IMPORTS.send({});"],
    ["doors/src/index.ts", "export const f = (env: any) => env.QUEUES.IMPORTS.send({});"],
    ["doors/src/index.ts", "export const f = (env: any) => { const QUEUES = env; return QUEUES.IMPORTS; };"],
    ["doors/src/index.ts", `${QUEUES_IMPORT}export const f = (QUEUES: any) => QUEUES.IMPORTS;`],
    ["doors/src/import/index.ts", "export const f = (env: any) => env.FILES.putChunks('n', 'k', []);"],
    ["doors/src/file-bytes.ts", "export const f = (env: any) => env.FILES_LOCATE.locate('n');"],
    [OPERATOR, "export const f = (env: any) => env.FILES.putChunks('n', 'k', []);"],
    [CODEMODE_ENTRY, "export const f = (env: any) => env.OWNER.getByName('bob');"],
    [CODEMODE_ENTRY, "export const f = (env: any) => env.RUNNER.getByName('bob');"],
    [CODEMODE_ENTRY, "class H { env: any; f(n: string) { return this.env.RUNNER.getByName(n); } }"],
    ["codemode/src/codemode.ts", "export const f = (o: any) => o.env.CODEMODE.getByName('bob');"],
    // Another Worker's own objects, or a Worker's own from a source its rules do not name.
    [CODEMODE_ENTRY, "class H { env: any; f(n: string) { return this.env.SLOTS.getByName(n); } }"],
    ["sandbox/src/slots.ts",
     "class H { env: any; f(n: string) { return this.env.SLOTS.getByName(n); } }"],
  ])("sees, in %s, %s", (fileName, source) => {
    expect(binderProblems(fileName, source)).not.toEqual([]);
  });

  it.each([
    ["doors/src/binder.ts", "export const f = (ns: any) => ns.getByName('alice');"],
    [CODEMODE_ENTRY,
     "class H { env: any; f(n: string) { return this.env.CODEMODE.getByName(n); } }"],
    ["doors/src/binder.ts",
     "function built(k: any, b: any) { return { ...b, caller: callerOf(k, b.owner) }; }"],
    ["doors/src/binder.ts", "export const f = (env: any, b: any) =>" +
     " ({ binding: built('account', b) as any, stub: env.OWNER.getByName(b.owner) });"],
    ["doors/src/binder.ts", "export function withAccount({ binding, stub }: any) {" +
     " return { binding: built(bindingKind(binding), binding), stub }; }"],
    ["doors/src/app.ts",
     "export const f = ({ binding, stub }: any) => stub.collectionWrite(binding, {});"],
    ["doors/src/app.ts",
     "export const f = (bound: any) => bound.stub.collectionWrite(bound.binding, {});"],
    ["doors/src/app.ts",
     "export const f = ({ binding, stub }: any, name: string) => stub[name](binding, {});"],
    ["doors/src/app.ts", "export const f = (code: any) => code.stub.devicePairClaim({});"],
    ["doors/src/app.ts", "export const f = (held: any) =>" +
     " held.bound.stub.fetch(socketRequest(held.bound, 'c', 'h'));"],
    ["doors/src/app.ts", "export const f = ({ binding, stub }: any, s: any) =>" +
     " callDoor({ binding, stub }, 'fileStat', {}, s);"],
    ["doors/src/tools.ts", "export const f = ({ binding, stub }: any) =>" +
     " (stub as any)[row.door as any](binding);"],
    ["doors/src/connect.ts",
     "export let read: Awaited<ReturnType<typeof stub.fileRead>> | null = null;"],
    ["doors/src/app.ts", "export async function f(bounds: any[]) {" +
     " for (const { binding, stub } of bounds) { await stub.collectionWrite(binding, {}); } }"],
    ["doors/src/binder.ts", "export function rebound(env: any, { binding }: any) { return {" +
     " binding: built(bindingKind(binding), binding)," +
     " stub: env.OWNER.getByName(binding.owner) }; }"],
    ["doors/src/session.ts", "export const f = (r: Request) => r.headers.get('Cookie');"],
    ["doors/src/app.ts", "export const h = { 'Set-Cookie': 'x' };"],
    ["doors/src/directory.ts", "export const f = (env: any) => env.DIRECTORY.get('c:control');"],
    ["doors/src/connect.ts", "export const f = (env: any) => env.GATEWAY.verify('a', 'c', 1, 'b');"],
    ["doors/src/egress.ts", "export const f = (env: any) => env.EGRESS.forward('a', 'c', 1, 'b', r);"],
    [OPERATOR, "export const f = (env: any) => env.FILES_LOCATE.locate('n');"],
    ["doors/src/import/index.ts", "export const f = (env: any) => env.IMPORT_STAGING.get('k');"],
    ["doors/src/index.ts", `${QUEUES_IMPORT}export const f = (b: any) => b.queue === QUEUES.IMPORTS;`],
  ])("allows, in %s, %s", (fileName, source) => {
    expect(binderProblems(fileName, source)).toEqual([]);
  });
});
