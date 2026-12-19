/**
 * The binder is the only binder (research checklist 1, 6, 17).
 *
 * - `getByName` appears only in `doors/src/binder.ts`, across every Worker's source, but
 *   where a Worker names its own classes' objects, each place stated in its own rules
 *   (`OWN_OBJECTS`, its `guards/rules.ts`: a source and the namespaces it names), and in the
 *   postmaster's entry, on `this.env.OWNER` (`POSTMASTER`): the one carrier between owners,
 *   which binds a visitor alone (ADR-032 d2; `postmaster-worker.md`). No source names another
 *   way to an object id (`idFromName`, `idFromString`, `newUniqueId`). The owner's object
 *   names no object at all.
 * - In the binder, only `bound`, beside the binding `built` made, and the entries to the
 *   doors that take no binding, each beside what names its owner for it, checked there
 *   (`pairCode`, a pairing code's routing MAC; `sandboxBilledBy`, E2B's sealed route;
 *   `sandboxRungBy`, a message of the ring queue's batch), name an owner's object (`NAMERS`).
 * - Only the binder names the routing keyring (`ROUTING_KEYRING`), by any spelling `nameOf`
 *   reads (an identifier, a string, a computed key, an import of the contract's constant); the
 *   doors' generated env declares it and reads nothing. So no other doors source holds the key
 *   a pair code or socket ticket is MAC'd and a route sealed under, by any function
 *   (`mintToken`, `sealRoute`, `sealBlob`, an HMAC of its own), and the binder only verifies
 *   with it: a code or route the doors take was made by its owner's own object. What it leaves:
 *   a key reached at run time without naming it (`Object.values(env)`, a name built from
 *   parts). Only the doors' queue entry (`index.ts`) and the binder name the ring queue
 *   (`RING`), so no doors source makes a ring batch (`unbound-doors.md`).
 * - The binder holds the rest at run time (`binder.ts` `boundStub`): what `bound` hands is a
 *   frozen object of the doors that take a binding, each taking only the one binding `built`
 *   made for it (`test/binder.test.ts` "reaches no door with any binding but its stub's own,
 *   whatever its type"), and the entries hand no object. So these rules are what the binder's
 *   hold rests on: no other source reaches an owner's object, none reaches one by a bare owner
 *   name, and no binding the doors hand names a second owner (`built`), so no path between
 *   owners is left in the doors: cross-owner traffic has no way but the postmaster's
 *   (ADR-032 d2; `postmaster.md`).
 * - Only `session.ts` reads the `Cookie` header, and only `directory.ts` touches the
 *   directory, whose keys hold no cookie or session hash.
 * - Only `connect.ts` reaches the gateway (`GATEWAY`), so a pasted key or an OAuth code
 *   has one path, to the gateway's connect entrypoint; only `egress.ts` reaches its egress
 *   entrypoint (`EGRESS`), so a blob the owner's object handed out is forwarded on one path;
 *   only `file-bytes.ts` reaches the files Worker (`FILES`), the file door's bytes (an
 *   upload's, and the cutover import's); only `operator.ts` reaches its locate
 *   (`FILES_LOCATE`), the operator channel's `restore.locate`; and only `import/` reaches the
 *   import window's bucket and queue (`IMPORT_STAGING`, `IMPORTS`). These names, with the routing
 *   keyring's and the ring queue's, are one table (`OWNED_NAMES`), each read by any spelling
 *   `nameOf` reads, so `env["EGRESS"]` is `env.EGRESS`.
 * - Consent is never remembered: no source names `remember` or `isConsentRemembered`.
 *
 * A tripwire for our own code, read from the syntax tree, not proof against deliberate
 * evasion: a name computed at run time (`env.OWNER[name]`) passes it.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ruleLists } from "../../ci/kit/owed";
import { envFile, parse, reporter, workerSources } from "../../ci/kit/sources";

import { IMPORT_WINDOW as WINDOW } from "./rules";

const BINDER = "doors/src/binder.ts";
/** The doors' entry, whose queue dispatch names each queue it consumes. */
const INDEX = "doors/src/index.ts";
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
/**
 * The postmaster's entry, and the owner objects' namespace there: the one source beside the
 * binder that names an owner's object, for the visitor binding it builds.
 */
const POSTMASTER = "postmaster/src/index.ts";
const POSTMASTER_OWNERS = "this.env.OWNER";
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
/** The key routing tokens are MAC'd and routes sealed under: the binder's alone to read. */
const ROUTING_KEY = "ROUTING_KEYRING";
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

/**
 * The names only one place in the doors may hold, each with that place and what holding it
 * elsewhere does: a binding, the routing keyring or the ring queue. Every one is read through
 * `nameOf`, as an identifier, a string or a computed key, so `env["EGRESS"]` is
 * `env.EGRESS`; the generated env (`ENV`) may declare each and read none.
 */
const OWNED_NAMES: readonly { readonly names: ReadonlySet<string>;
                              readonly where: (fileName: string) => boolean;
                              readonly what: string;
                              /** Read from the generated queue names (`QUEUES.IMPORTS`,
                               *  `QUEUES["IMPORTS"]`), the name is a queue's, reaching nothing. */
                              readonly queueNamed?: true }[] = [
  { names: new Set(["DIRECTORY"]), where: (f) => f === DIRECTORY,
    what: "touches the directory outside directory.ts" },
  { names: new Set(["GATEWAY"]), where: (f) => f === CONNECT,
    what: "reaches the gateway outside connect.ts" },
  { names: new Set(["FILES"]), where: (f) => f === FILE_BYTES,
    what: "reaches the files Worker outside file-bytes.ts" },
  { names: new Set(["FILES_LOCATE"]), where: (f) => f === OPERATOR,
    what: "reaches the files Worker's locate outside operator.ts" },
  { names: IMPORT_WINDOW, where: (f) => f.startsWith(IMPORT),
    what: "reaches the import window outside import/", queueNamed: true },
  { names: new Set(["EGRESS"]), where: (f) => f === EGRESS,
    what: "forwards egress outside egress.ts" },
  { names: new Set([ROUTING_KEY]), where: (f) => f === BINDER,
    what: "names the routing keyring outside the binder" },
  { names: new Set(["RING"]), where: (f) => f === INDEX || f === BINDER,
    what: "names the ring queue outside the doors' queue entry and the binder" },
];

/** The object `node` is the member name of (`o.name`, `o["name"]`), as written; else null. */
function memberOf(node: ts.Node, file: ts.SourceFile): string | null {
  const at = node.parent;
  return at !== undefined && ((ts.isPropertyAccessExpression(at) && at.name === node)
    || (ts.isElementAccessExpression(at) && at.argumentExpression === node))
    ? at.expression.getText(file) : null;
}

/** The binder's top-level function that `node` is in, by name; null outside any. */
function enclosing(node: ts.Node): string | null {
  let at = node;
  while (at.parent !== undefined && !ts.isSourceFile(at.parent)) {
    at = at.parent;
  }
  return ts.isFunctionDeclaration(at) ? at.name?.text ?? null : null;
}

/**
 * The binder's functions that name an owner's object: `bound`, for the binding `built` made,
 * and each door that takes no binding's entry, beside what names its owner for it, checked there.
 */
const NAMERS = new Set(["bound", "pairCode", "sandboxBilledBy", "sandboxRungBy"]);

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
        && !(on !== null && (OWN_OBJECTS.get(fileName) ?? []).includes(on))
        && !(fileName === POSTMASTER && on === POSTMASTER_OWNERS)) {
      report(node, "names getByName outside the binder");
    }
    if (name !== null && OBJECT_IDS.has(name)) {
      report(node, `names ${name}, another way to an object`);
    }
    const owned = doors && name !== null
      ? OWNED_NAMES.find((rule) => rule.names.has(name)) : undefined;
    // The generated env declares each binding.
    if (owned !== undefined && !owned.where(fileName)
        && !(fileName === ENV && ts.isPropertySignature(node.parent) && node.parent.name === node)
        && !(owned.queueNamed && queueNames && memberOf(node, file) === QUEUE_NAMES)) {
      report(node, `${owned.what} (${name})`);
    }
    if (doors && name !== null && REMEMBERING.has(name)) {
      report(node, `names ${name}: consent is never remembered`);
    }
    if (doors && ts.isStringLiteralLike(node) && /^cookie$/i.test(node.text)
        && fileName !== SESSION) {
      report(node, "reads the Cookie header outside session.ts");
    }
    if (fileName === BINDER && name === "getByName" && !NAMERS.has(enclosing(node) ?? "")) {
      report(node, "names an owner's object outside bound and the unbound doors' entries");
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
    ["doors/src/mcp.ts", "export const f = ({ OWNER: { getByName } }: any) => getByName('a');"],
    ["owner/src/owner-do.ts", "export const f = (ns: any) => ns.getByName('bob');"],
    [OWNER_DO, "export const f = (env: any) => env.STORES.getByName('x');"],
    [OWNER_DO, "export const f = (env: any) => env.OWNER.getByName('bob');"],
    ["doors/src/binder.ts", "export const f = (ns: any) => ns.get(ns.idFromName('bob'));"],
    // An owner's object named in the binder but beside a built binding (`bound`) or a
    // checked code, route or ring (an unbound door's entry): a bare name, as `ownerObject` was.
    ["doors/src/binder.ts", "export function bindVisit(env: any, host: string)" +
     " { return env.OWNER.getByName(host); }"],
    ["doors/src/binder.ts", "export function ownerObject(env: any, owner: string) {" +
     " return env.OWNER.getByName(owner); }"],
    // The routing keyring named outside the binder, or the ring queue outside the queue entry.
    ["doors/src/e2b-hooks.ts",
     "export const f = (env: any, b: any) => sealBlob(parseRing(env.ROUTING_KEYRING), {}, b);"],
    ["doors/src/e2b-hooks.ts",
     "export const f = (env: any, b: any) => sealBlob(parseRing(env['ROUTING_KEYRING']), {}, b);"],
    ["doors/src/egress.ts", "export const f = (env: any, t: string) =>" +
     " verifyToken(env.ROUTING_KEYRING, 'egress', t);"],
    ["doors/src/device.ts", 'import { ROUTING_KEYRING } from "../../contract/src/routing-mac";'],
    [ENV, "export const f = (env: any) => env.ROUTING_KEYRING;"],
    ["doors/src/ring.ts", `${QUEUES_IMPORT}export const b = { queue: QUEUES.RING };`],
    ["doors/src/ring.ts", `${QUEUES_IMPORT}export const b = { queue: QUEUES["RING"] };`],
    ["doors/src/binder.ts", "export const f = (ns: any) => ns.getByName('alice');"],
    ["doors/src/app.ts", "export const f = (r: Request) => r.headers.get('Cookie');"],
    ["doors/src/app.ts", "export const f = (r: Request) => r.headers.get('cookie');"],
    ["doors/src/authorize.ts", "export const f = (o: any) => o.approveConsent(r, h, { remember });"],
    ["doors/src/authorize.ts", "export const f = (o: any) => o.isConsentRemembered(r, a, x);"],
    ["doors/src/app.ts", "export const f = (env: any) => env.DIRECTORY.put('k:x', 'y');"],
    ["doors/src/directory.ts", "export const k = 's:session';"],
    // Each binding by a string key, as by its name (review 6093b).
    ["doors/src/app.ts", "export const f = (env: any) => env['DIRECTORY'].put('k:x', 'y');"],
    ["doors/src/app.ts", "export const f = (env: any) => env['GATEWAY'].seal('a', 'c', 1, 'k');"],
    ["doors/src/import/index.ts", "export const f = (env: any) => env['FILES'].putChunks('n');"],
    ["doors/src/file-bytes.ts", "export const f = (env: any) => env['FILES_LOCATE'].locate('n');"],
    ["doors/src/erase.ts", "export const f = (env: any) => env['IMPORTS'].send({});"],
    ["doors/src/connect.ts", "export const f = (env: any) => env['EGRESS'].forward('a', r);"],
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
    // The postmaster names the owner objects in its entry alone, and nothing else there.
    ["postmaster/src/deliver.ts",
     "class H { env: any; f(n: string) { return this.env.OWNER.getByName(n); } }"],
    [POSTMASTER, "export const f = (env: any) => env.OWNER.getByName('bob');"],
    [POSTMASTER, "class H { env: any; f(n: string) { return this.env.SLOTS.getByName(n); } }"],
    [POSTMASTER, "class H { env: any; f(n: string) { return this.env.OWNER.idFromName(n); } }"],
  ])("sees, in %s, %s", (fileName, source) => {
    expect(binderProblems(fileName, source)).not.toEqual([]);
  });

  it.each([
    [CODEMODE_ENTRY,
     "class H { env: any; f(n: string) { return this.env.CODEMODE.getByName(n); } }"],
    [POSTMASTER, "class H { env: any; f(n: string) { return this.env.OWNER.getByName(n); } }"],
    // The binder's functions that name an owner's object.
    ["doors/src/binder.ts", "function bound(env: any, k: any, b: any) {" +
     " return { binding: built(k, b), stub: env.OWNER.getByName(b.owner) }; }"],
    ["doors/src/binder.ts", "export async function sandboxBilledBy(env: any, r: unknown) {" +
     " const o = await openRoute(env.ROUTING_KEYRING, r); return env.OWNER.getByName(o); }"],
    [BINDER, `${QUEUES_IMPORT}export const ring = (b: any) => b.queue === QUEUES.RING;`],
    // The binder reads the routing keyring; the generated env declares it.
    [BINDER, "export const f = (env: any, c: unknown) =>" +
     " verifyToken(env.ROUTING_KEYRING, 'pair', c);"],
    [ENV, "export interface DoorsEnv { readonly ROUTING_KEYRING: string; }"],
    [INDEX, `${QUEUES_IMPORT}export const f = (b: any) => b.queue === QUEUES.RING;`],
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
