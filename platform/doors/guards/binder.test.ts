/**
 * The binder is the only binder (research checklist 1, 6, 17).
 *
 * - `getByName` appears only in `doors/src/binder.ts`, across every Worker's source, but
 *   where a Worker names its own classes' objects, each place stated in its own rules
 *   (`OWN_OBJECTS`, its `guards/rules.ts`: a source and the namespaces it names), and no
 *   source names another way to an object id (`idFromName`, `idFromString`, `newUniqueId`).
 *   The owner's object names no object at all.
 * - In the binder, only `bound`, beside the binding `built` made, and `ownerObject`, an
 *   `Unbound` stub, name an owner's object.
 * - The compiler holds the rest (`binder.ts` `Handed`, `BoundStub`): a bound door takes only a
 *   binding `built` made, which a `#private` brand marks, so a binding written or re-owned by
 *   a spread reaches no door (`test/binder.test.ts` "is never re-owned"). The guard refuses
 *   the ways around the brand that need no `any`: a cast to what only the binder makes (its
 *   brand, a `Bound`, a raw stub) but in its makers (`built`, the socket requests) or of a
 *   `built` or `bound` call; a type predicate naming one; any other source naming the brand;
 *   and `Object.assign`, whose type keeps it. So no binding names a second owner:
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
 * evasion: a value typed `any` passes the brand, as it passes every type.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ruleLists } from "../../ci/kit/owed";
import { envFile, parse, reporter, workerSources } from "../../ci/kit/sources";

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

/** The binder's top-level function that `node` is in, by name; null outside any. */
function enclosing(node: ts.Node): string | null {
  let at = node;
  while (at.parent !== undefined && !ts.isSourceFile(at.parent)) {
    at = at.parent;
  }
  return ts.isFunctionDeclaration(at) ? at.name?.text ?? null : null;
}

/** `node` with its `as`, `satisfies`, `!` and parentheses taken off. */
function bare(node: ts.Expression): ts.Expression {
  return ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
    || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)
    ? bare(node.expression) : node;
}

/**
 * What only the binder makes, by type (`binder.ts`): a binding `built` made (`Handed`, its
 * brand `Made`), a socket request built from one, the stub that takes only those, and the
 * raw stub that takes any binding. No other doors source names them.
 */
const MADE = new Set(["Made", "Handed", "SocketRequest", "BoundStub", "DurableObjectStub"]);
/** What no cast or type predicate makes but the binder's makers: the made, and a `Bound`. */
const FORGED = new Set([...MADE, "Bound"]);
/** The binder's makers: `built`, of `Handed`; the socket requests, of `SocketRequest`. */
const MAKERS = new Set(["built", "socketRequest", "deviceSocketRequest"]);
/** The binder's calls whose answer is made already, a cast of which re-types it alone. */
const MADE_BY = new Set(["built", "bound"]);
/** The binder's functions that name an owner's object. */
const NAMERS = new Set(["bound", "ownerObject"]);

/** The name a type reference names, its last part. */
function referred(node: ts.TypeReferenceNode): string {
  return ts.isIdentifier(node.typeName) ? node.typeName.text : node.typeName.right.text;
}

/** Whether `type` names, at any depth, what only the binder makes (`FORGED`). */
function forged(type: ts.Node): boolean {
  return (ts.isTypeReferenceNode(type) && FORGED.has(referred(type)))
    || (ts.forEachChild(type, (child) => (forged(child) ? true : undefined)) ?? false);
}

/**
 * Whether `node`, a cast or a type predicate, makes what only the binder makes: anywhere but
 * the binder's makers, unless it re-types a `built` or `bound` call's answer.
 */
function forges(node: ts.AsExpression | ts.TypeAssertion | ts.TypePredicateNode,
                binder: boolean): boolean {
  if (node.type === undefined || !forged(node.type)) {
    return false;
  }
  if (!binder) {
    return true;
  }
  if (MAKERS.has(enclosing(node) ?? "")) {
    return false;
  }
  const made = ts.isTypePredicateNode(node) ? null : bare(node.expression);
  return !(made !== null && ts.isCallExpression(made) && ts.isIdentifier(made.expression)
           && MADE_BY.has(made.expression.text));
}

/** Each way `source` breaks the binder's rules, as `file:line: what`. */
export function binderProblems(fileName: string, source: string): string[] {
  const file = parse(fileName, source);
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
    if (fileName === BINDER && name === "getByName" && !NAMERS.has(enclosing(node) ?? "")) {
      report(node, "names an owner's object outside bound and ownerObject");
    }
    if (doors && fileName !== BINDER && ts.isTypeReferenceNode(node)
        && MADE.has(referred(node))) {
      report(node, `names ${referred(node)}, which only the binder makes`);
    }
    if (doors && (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)
                  || ts.isTypePredicateNode(node)) && forges(node, fileName === BINDER)) {
      report(node, "casts to what only the binder makes: only the postmaster names a second " +
             "owner");
    }
    if (doors && ts.isPropertyAccessExpression(node) && node.name.text === "assign"
        && node.expression.getText(file) === "Object") {
      report(node, "Object.assign, whose type keeps the binder's brand on what it changes");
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
    // An owner's object named in the binder but beside a built binding (`bound`) or `Unbound`.
    ["doors/src/binder.ts", "export function bindVisit(env: any, host: string)" +
     " { return env.OWNER.getByName(host); }"],
    ["doors/src/binder.ts", "export const f = (ns: any) => ns.getByName('alice');"],
    // A cast or a predicate making what only the binder makes, or a source naming its brand.
    ["doors/src/binder.ts", "export function rebound(env: any, b: any) { return { binding:" +
     " { ...b.binding, owner: 'h' } as Handed, stub: b.stub }; }"],
    ["doors/src/binder.ts", "export const f = (b: any) => ({ binding: b, stub: b }) as Bound;"],
    ["doors/src/app.ts", "export const f = (b: any, host: string) =>" +
     " ({ ...b, binding: { ...b.binding, owner: host } }) as Bound;"],
    ["doors/src/app.ts", "export const f = (b: any) => <Handed<AccountBinding>>b;"],
    ["doors/src/app.ts", "export const f = (b: any): b is Bound => b !== null;"],
    ["doors/src/app.ts",
     "export const f = (s: any) => s as unknown as DurableObjectStub<OwnerDoors>;"],
    ["doors/src/app.ts", "export function f(b: any): Handed { return b; }"],
    ["doors/src/app.ts", "export type Visit = Parameters<BoundStub['collectionWrite']>[0];"],
    // `Object.assign`, whose type keeps the brand on the binding it changes.
    ["doors/src/app.ts", "export const f = (b: any, host: string) =>" +
     " Object.assign({}, b.binding, { owner: host });"],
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
    [CODEMODE_ENTRY,
     "class H { env: any; f(n: string) { return this.env.CODEMODE.getByName(n); } }"],
    // The binder's makers, and a cast that re-types a `built` or `bound` call's answer.
    ["doors/src/binder.ts", "function built(k: any, b: any) {" +
     " return handBinding(k, { ...b, caller: b.owner }) as Handed<BindingOf<any>>; }"],
    ["doors/src/binder.ts", "function bound(env: any, k: any, b: any) {" +
     " return { binding: built(k, b), stub: env.OWNER.getByName(b.owner) }; }"],
    ["doors/src/binder.ts", "export function ownerObject(env: any, owner: string): Unbound {" +
     " return env.OWNER.getByName(owner); }"],
    ["doors/src/binder.ts", "export function rebound(env: any, { binding }: any) {" +
     " return bound(env, bindingKind(binding), binding) as Bound<any>; }"],
    ["doors/src/binder.ts", "export function withAccount({ binding, stub }: any) {" +
     " return { binding: built(bindingKind(binding), binding) as Handed<any>, stub }; }"],
    ["doors/src/binder.ts", "export function socketRequest({ binding }: any): SocketRequest {" +
     " return new Request('https://x', {}) as SocketRequest; }"],
    ["doors/src/app.ts", "export const f = (b: Bound) => b.stub.collectionWrite(b.binding, {});"],
    ["doors/src/oidc.ts", "export const f = (r: unknown, x: string) => r as typeof x;"],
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
