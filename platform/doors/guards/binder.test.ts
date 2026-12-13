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
 *   a spread reaches no door (`test/binder.test.ts` "is never re-owned"), and `built` freezes
 *   it, so none is re-owned in place. The guard refuses the ways around the brand, each by
 *   the type the compiler resolves, not the names written (`brandProblems`, over the doors'
 *   source as the typecheck compiles it): a cast or type predicate whose type carries the
 *   brand (at its top or in a field, a `Bound`'s binding), is a raw stub (a bound door taking
 *   a binding without it) or a generic's bare `T`, but in the binder's makers (`built`, the
 *   socket requests) or re-typing a `built` or `bound` call; in any other source, a
 *   declaration with no value (`declare`, an overload, a `!`) or a type argument whose type
 *   carries it, and a type or import that resolves to the brand itself; and `Object.assign`,
 *   whose type keeps it. So no binding names a second owner but by a value typed `any` or
 *   `never`: cross-owner traffic is the postmaster's alone (ADR-032 d2; `postmaster.md`).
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
 * A tripwire for our own code, not proof against deliberate evasion: a value typed `any` or
 * `never` passes the brand, as it passes every type.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readerProgram } from "../../ci/kit/answer-reads";
import { ruleLists } from "../../ci/kit/owed";
import { PLATFORM } from "../../ci/paths";
import { UNBOUND_DOORS } from "../../contract/src/doors";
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

/** The binder's makers: `built`, of `Handed`; the socket requests, of `SocketRequest`. */
const MAKERS = new Set(["built", "socketRequest", "deviceSocketRequest"]);
/** The binder's calls whose answer is made already, a cast of which re-types it alone. */
const MADE_BY = new Set(["built", "bound"]);
/** The binder's functions that name an owner's object. */
const NAMERS = new Set(["bound", "ownerObject"]);
/** How deep in a type's fields its brand is looked for: a `Bound`'s binding is one down. */
const FIELDS_DEEP = 2;

/** Every module of the doors' own source, from `platform/`. */
function doorsSources(dir = "doors/src"): string[] {
  return readdirSync(join(PLATFORM, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? doorsSources(`${dir}/${entry.name}`)
      : entry.name.endsWith(".ts") ? [`${dir}/${entry.name}`] : []);
}

/** `Made`'s `#made` in the binder: the brand's one declaration, which the rules read. */
function brandOf(binder: ts.SourceFile): ts.Declaration {
  for (const statement of binder.statements) {
    if (ts.isClassDeclaration(statement) && statement.name?.text === "Made") {
      const member = statement.members.find((each) => each.name !== undefined
        && ts.isPrivateIdentifier(each.name) && each.name.text === "#made");
      if (member !== undefined) {
        return member;
      }
    }
  }
  throw new Error(`${BINDER}: no \`Made\` with its \`#made\`, the brand the guard reads`);
}

/**
 * Each way in `files` (from `platform/`) of `program` around the brand, by the type the
 * compiler resolves: so an alias, a renamed import, an inline `import()`, an indexed or derived
 * type and a generic's `T` are read alike. A type carries the brand at its top or in a field
 * (`FIELDS_DEEP`: a `Bound`'s binding).
 * - A cast or type predicate may not make a type that carries it, a raw stub (a bound door
 *   taking a binding without it) or a bare type parameter (a generic's own cast), but in the
 *   binder's makers or re-typing a `built` or `bound` call's answer.
 * - Outside the binder, nothing else gives a value such a type unmade: no declaration without
 *   a value (`declare`, an overload, a `!` field or variable) is typed one, and no call is
 *   given one as a type argument (`forge<Bound>()`, `request.json<Bound>()`).
 * - Outside the binder, no type written or imported resolves to the brand itself (`Handed`,
 *   `SocketRequest`, `Made`, a `Bound`'s binding): so no entry's parameter claims one from a
 *   caller the compiler does not see.
 */
function brandProblems(program: ts.Program, files: readonly string[]): string[] {
  const checker = program.getTypeChecker();
  const binder = program.getSourceFile(join(PLATFORM, BINDER));
  if (binder === undefined) {
    throw new Error(`${BINDER} is not in the program the guard reads`);
  }
  const brand = brandOf(binder);
  const owner = program.getSourceFile(join(PLATFORM, "contract/src/owner-doors.ts"));
  const declared = owner?.statements.find((each): each is ts.InterfaceDeclaration =>
    ts.isInterfaceDeclaration(each) && each.name.text === "OwnerDoors");
  if (declared === undefined) {
    throw new Error("contract/src/owner-doors.ts: no `OwnerDoors`, whose doors the guard reads");
  }
  const bound = new Set(checker.getPropertiesOfType(checker.getTypeAtLocation(declared))
    .map((door) => door.name).filter((door) => !UNBOUND_DOORS.includes(door)));
  /** Whether `type` carries the brand at its top, or in a field `deep` down. */
  const carries = (type: ts.Type, deep: number): boolean => {
    if ((type.isUnion() || type.isIntersection())
        && type.types.some((each) => carries(each, deep))) {
      return true;
    }
    const fields = checker.getPropertiesOfType(type);
    if (fields.some((field) => field.declarations?.includes(brand) === true)) {
      return true;
    }
    if (deep === 0 || checker.getSignaturesOfType(type, ts.SignatureKind.Call).length > 0) {
      return false;
    }
    return [...fields.map((field) => checker.getTypeOfSymbol(field)),
            ...checker.getIndexInfosOfType(type).map((index) => index.type)]
      .some((each) => carries(each, deep - 1));
  };
  /** Whether `type` is a stub with a bound door that takes a binding without the brand. */
  const raw = (type: ts.Type): boolean => checker.getPropertiesOfType(type).some((door) =>
    bound.has(door.name) && checker.getSignaturesOfType(checker.getTypeOfSymbol(door),
      ts.SignatureKind.Call).some((call) => {
      const first = call.getParameters()[0];
      return first === undefined || !carries(checker.getTypeOfSymbol(first), 0);
    }));
  const parameter = (type: ts.Type) => (type.flags & ts.TypeFlags.TypeParameter) !== 0;
  const problems: string[] = [];
  for (const path of files) {
    const file = program.getSourceFile(join(PLATFORM, path));
    if (file === undefined) {
      throw new Error(`${path} is not in the program the guard reads`);
    }
    const inBinder = path === BINDER;
    const report = (node: ts.Node, what: string) => {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      problems.push(`${path}:${line}: ${what}`);
    };
    const visit = (node: ts.Node): void => {
      const cast = ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)
        ? node : null;
      const made = cast === null ? null : bare(cast.expression);
      if ((cast !== null && !ts.isConstTypeReference(cast.type))
          || (ts.isTypePredicateNode(node) && node.type !== undefined)) {
        const target = checker.getTypeFromTypeNode((cast ?? node as ts.TypePredicateNode).type!);
        const allowed = inBinder && (MAKERS.has(enclosing(node) ?? "")
          || (made !== null && ts.isCallExpression(made) && ts.isIdentifier(made.expression)
              && MADE_BY.has(made.expression.text)));
        if (!allowed && (carries(target, FIELDS_DEEP) || raw(target) || parameter(target))) {
          report(node, `makes ${checker.typeToString(target)}, which only the binder makes`);
        }
      }
      const unvalued = unvaluedType(node);
      if (!inBinder && unvalued !== undefined) {
        const typed = checker.getTypeFromTypeNode(unvalued);
        if (carries(typed, FIELDS_DEEP)) {
          report(node, `declares ${checker.typeToString(typed)} with no value, which only ` +
                 "the binder makes");
        }
      }
      if (!inBinder && ts.isTypeNode(node)) {
        const named = checker.getTypeFromTypeNode(node);
        if (carries(named, 0)) {
          report(node, `names ${checker.typeToString(named)}, which only the binder makes`);
        }
      }
      if (!inBinder && ts.isImportSpecifier(node)) {
        const alias = checker.getSymbolAtLocation(node.name);
        const target = alias === undefined ? undefined : checker.getAliasedSymbol(alias);
        if (target !== undefined && (target.flags & ts.SymbolFlags.Type) !== 0
            && carries(checker.getDeclaredTypeOfSymbol(target), 0)) {
          report(node, `imports ${target.name}, which only the binder makes`);
        }
      }
      if (!inBinder && ts.isCallExpression(node)) {
        for (const argument of node.typeArguments ?? []) {
          const given = checker.getTypeFromTypeNode(argument);
          if (carries(given, FIELDS_DEEP)) {
            report(argument, `passes ${checker.typeToString(given)} as a type argument, ` +
                   "which only the binder makes");
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return [...new Set(problems)];
}

/**
 * The type `node` declares with no value to hold it, if it is such a declaration: one in an
 * ambient context (`declare`), a `!` variable or field, or a signature with no body.
 */
function unvaluedType(node: ts.Node): ts.TypeNode | undefined {
  let ambient = node.getSourceFile().isDeclarationFile;
  for (let at: ts.Node | undefined = node; !ambient && at !== undefined; at = at.parent) {
    ambient = ts.canHaveModifiers(at)
      && ts.getModifiers(at)?.some((each) => each.kind === ts.SyntaxKind.DeclareKeyword) === true;
  }
  if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
    return ambient || node.exclamationToken !== undefined ? node.type : undefined;
  }
  const bodied = ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)
    || ts.isGetAccessorDeclaration(node);
  return bodied && (ambient || node.body === undefined) ? node.type : undefined;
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
    // The binder's two functions that name an owner's object.
    ["doors/src/binder.ts", "function bound(env: any, k: any, b: any) {" +
     " return { binding: built(k, b), stub: env.OWNER.getByName(b.owner) }; }"],
    ["doors/src/binder.ts", "export function ownerObject(env: any, owner: string): Unbound {" +
     " return env.OWNER.getByName(owner); }"],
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

/** A probe of the doors, compiled beside them: each way around the brand, by its line. */
const PROBE = "doors/src/zz-brand-probe.ts";
const PROBE_LINES = [
  'import type { OwnerDoors } from "../../contract/src/owner-doors";',
  'import { bindPlatformFor, type Bound, type Handed as H } from "./binder";',
  'import type { DoorsEnv } from "./env";',
  "declare const env: DoorsEnv;",
  "declare const mine: Bound;",
  'const { stub } = bindPlatformFor(env, "host");',
  'const reowned = { ...mine.binding, owner: "host" };',
  "export const a = reowned as Parameters<typeof stub.collectionWrite>[0];",
  "export const b = reowned as H;",
  'export const c = { binding: reowned, stub } as import("./binder").Bound;',
  "export function forge<T>(value: unknown): T { return value as T; }",
  "export const d = forge<Bound>({ binding: reowned, stub });",
  "export const e = (value: unknown): value is Bound => value !== null;",
  "export const f = stub as unknown as DurableObjectStub<OwnerDoors>;",
  "export function made(value: unknown): Bound;",
  "export function made(value: unknown) { return value; }",
  "export const h = (bound: Bound) => bound.stub.collectionWrite(bound.binding, {} as never);",
  "export const i = (bound: Bound) => bound.binding.owner as string;",
  "export const j = (request: Request) => request.json<Bound>();",
  "export const k = (all: Map<string, Bound>, at: string) => all.get(at) ?? null;",
  "export const g = (binding: H) => binding.owner;",
];

/**
 * The doors' source and the probe, compiled once with the typecheck's own options, by the
 * first test that asks: a test alone compiles them itself.
 */
let compiled: ReturnType<typeof readerProgram> | undefined;
const doorsProgram = () => compiled ??= readerProgram(
  doorsSources(), {}, { [PROBE]: `${PROBE_LINES.join("\n")}\n` });

/** What `problems` find in `PROBE`, each as its line and its verb (`8 makes`), in order. */
const probeFinds = (problems: readonly string[]) => problems
  .filter((each) => each.startsWith(`${PROBE}:`))
  .map((each) => each.slice(PROBE.length + 1).replace(/^(\d+): (\w+).*$/, "$1 $2"));

// Large (`ci/classes.ts`): the compiler types the doors' whole source, as the typecheck does.
describe("the binder's brand", { tags: ["large"] }, () => {
  it("is made only where the binder makes it, by each type the compiler resolves", () => {
    expect(brandProblems(doorsProgram(), doorsSources())).toEqual([]);
  });

  it("finds each way around it in a probe: a renamed import, a declared value, a derived " +
     "type, an inline import, a generic's T and its type argument, a predicate, a raw stub, " +
     "an overload, a library's type argument and a name; a door's own call passes", () => {
    expect(probeFinds(brandProblems(doorsProgram(), [PROBE]))).toEqual([
      "2 imports", "5 declares", "8 makes", "8 names", "9 makes", "9 names", "10 makes",
      "11 makes", "12 passes", "13 makes", "14 makes", "15 declares", "19 passes", "21 names"]);
  });
});
