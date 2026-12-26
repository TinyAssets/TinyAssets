/**
 * The module-state rule (`ci/kit/module-state.ts`, ADR-032) held over every Worker's source:
 * the only exemptions are each Worker's own, for its own files (`MODULE_STATE`, in its
 * `guards/rules.ts`), each a symbol and its reason. The rule's own reading is held too: its
 * tables name every kind TypeScript has where they read, and each way found to run code at
 * load past it is a case it sees.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  EXPRESSIONS, type Exemption, MEMBERS, moduleState, STATEMENTS, unexempted,
} from "../kit/module-state";
import { ruleLists } from "../kit/owed";
import { workerSources } from "../kit/sources";

/** Each workspace's exemptions, by workspace. */
const EXEMPTIONS = await ruleLists<readonly Exemption[]>("MODULE_STATE");

describe("module-state guard", () => {
  it("finds no module-level mutable state in any Worker's source but what it exempts", () => {
    const sources = workerSources();
    expect([...sources.keys()]).toContain("owner/src/owner-do.ts");
    expect(unexempted(sources, [...EXEMPTIONS.values()].flat())).toEqual([]);
  });

  it("takes each Worker's exemptions for its own files alone, each a symbol with its reason",
     () => {
    expect([...EXEMPTIONS.keys()]).toEqual(["doors", "gateway", "owner"]);
    for (const [workspace, exemptions] of EXEMPTIONS) {
      for (const each of exemptions) {
        expect(each.file.startsWith(`${workspace}/src/`), each.file).toBe(true);
        expect([each.symbol, each.reason].every((text) => text.trim() !== ""), each.file)
          .toBe(true);
      }
    }
  });

  it("exempts a symbol in its one file alone, and refuses an exemption that covers nothing",
     () => {
    const pool: Exemption = { file: "w/src/a.ts", symbol: "POOL", reason: "the isolate's" };
    const source = "const POOL = new Map();\n";
    expect(unexempted(new Map([[pool.file, source]]), [pool])).toEqual([]);
    // Another finding in the file, or the same text in another file, is not exempt.
    expect(unexempted(new Map([[pool.file, `${source}export let spare = 0;\n`]]), [pool]))
      .toEqual(["w/src/a.ts:2: a module-level binding that is not const"]);
    expect(unexempted(new Map([["w/src/b.ts", source], [pool.file, "export const A = 1;\n"]]),
                      [pool]))
      .toEqual(["w/src/b.ts:1: POOL holds a value made at load or one that changes",
                "w/src/a.ts exempts POOL, which keeps no module state: delete the exemption"]);
    // So is an exemption whose file is gone.
    expect(unexempted(new Map([["w/src/b.ts", "export const A = 1;\n"]]), [pool]))
      .toEqual(["w/src/a.ts exempts POOL, which keeps no module state: delete the exemption"]);
    // A write through the global object is named by the member it writes.
    const interposer = "export function f(g: typeof fetch) { globalThis.fetch = g; }\n";
    expect(unexempted(new Map([["w/src/e.ts", interposer]]),
                      [{ file: "w/src/e.ts", symbol: "globalThis.fetch", reason: "pi-ai's" }]))
      .toEqual([]);
    expect(unexempted(new Map([["w/src/e.ts", interposer.replace(".fetch", ".other")]]),
                      [{ file: "w/src/e.ts", symbol: "globalThis.fetch", reason: "pi-ai's" }]))
      .toHaveLength(2);
  });

  it.each([
    "let count = 0;",
    "var seen;",
    "export let current: string | undefined;",
    "const cache = new Map<string, string>();",
    "const rows: string[] = [];",
    "const byOwner = {} as Record<string, number>;",
    "const nested = Object.freeze({ list: [] });",
    "const spread = Object.freeze([...other]);",
    "const spreadMade = Object.freeze({ ...build() });",
    "const made = build();",
    "const key = Symbol(build());",
    "const sticky = /a/g;",
    "const built = new RegExp(`^a{1,${MAX}}$`, 'gu');",
    "const copied = new RegExp(OTHER);",
    "const flagged = new RegExp(`a`, flags);",
    "class Holder { static last = 0; }",
    "class Holder { static readonly all: string[] = []; }",
    "class Holder { static { setup(); } }",
    "enum Lane { Todo, Done }",
    "export default { owners: [] };",
    "if (ready) { start(); }",
  ])("sees %s", (source) => {
    expect(moduleState("probe.ts", source)).toHaveLength(1);
  });

  it.each([
    "globalThis.owner = 'alice';",
    // A write through the global object from inside a body.
    "export function remember(owner: string) { globalThis.lastOwner = owner; }",
    "class C { m(v: string) { self.cache.rows[v] = v; } }",
    "const f = () => { global['seen'] += 1; };",
    "function g() { (globalThis as any).n++; }",
    "function g() { delete self.owner; }",
    "function g(v: string) { globalThis.cache.set(v, v); }",
    "function g(v: object) { Object.assign(globalThis, v); }",
    "function g(v: object) { Reflect.set(self.store, 'k', v); }",
    "function g() { const g = globalThis; g.x = 1; }",
    "function g(v: string) { ({ a: globalThis.owner } = { a: v }); }",
    "function g(v: string[]) { for (self.last of v) {} }",
  ])("sees a write through the global object: %s", (source) => {
    expect(moduleState("probe.ts", source).some((p) => /writes through/.test(p))).toBe(true);
  });

  it.each([
    "export function f() { Math.owner = 'alice'; }",
    "export function f() { console.log = () => undefined; }",
    "export function f() { Object.prototype.owner = 'alice'; }",
    "export function f() { crypto.cache = new Map(); }",
    "export function f() { JSON.last = 1; }",
    "export function f() { Array.prototype['last'] = 1; }",
    "export function f() { delete (Math as any).PI; }",
    "export function f() { (Date as any).calls++; }",
    "export function f() { ({ a: Math.owner } = { a: 1 }); }",
    "export function f() { Object.defineProperty(globalThis, 'owner', { value: 1 }); }",
    "export function f() { Object.defineProperty(Math, 'owner', { value: 1 }); }",
    "export function f() { Object.defineProperties(Object.prototype, {}); }",
    "export function f() { Object.assign(console, { owner: 1 }); }",
    "export function f() { Reflect.set(Date, 'now', () => 0); }",
    "export function f() { Object.freeze(JSON); }",
    "export function f() { Object . setPrototypeOf(crypto, null); }",
    "export function f() { const m = Math; return m; }",
    "export function f() { return { Math }; }",
  ])("sees a write through a built-in global: %s", (source) => {
    expect(moduleState("probe.ts", source)).toEqual(
      [expect.stringMatching(/^probe\.ts:1: writes through \w+: /)]);
  });

  it.each([
    // A source the bundler takes that is not `.ts`.
    ["probe.js", "export let current = null;"],
    ["probe.mjs", "export function f() { globalThis.owner = 1; }"],
    ["probe.mts", "let count = 0;"],
    ["probe.cts", "const cache = new Map();"],
    ["probe.tsx", "export function f() { self.owner = 1; }"],
  ])("scans %s too", (fileName, source) => {
    expect(moduleState(fileName, source)).not.toEqual([]);
  });

  it("collects every script extension from a Worker's src", () => {
    const root = mkdtempSync(join(tmpdir(), "module-state-"));
    try {
      mkdirSync(join(root, "w", "src", "deep"), { recursive: true });
      for (const name of ["a.ts", "b.js", "c.mjs", "d.mts", "e.tsx", "f.cts", "deep/g.cjs",
                          "notes.md"]) {
        writeFileSync(join(root, "w", "src", name), "");
      }
      expect([...workerSources(root).keys()].sort()).toEqual(
        ["w/src/a.ts", "w/src/b.js", "w/src/c.mjs", "w/src/d.mts", "w/src/deep/g.cjs",
         "w/src/e.tsx", "w/src/f.cts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("names every kind a top-level statement, an expression or a member can be", () => {
    const kinds = (...ranges: (readonly [ts.SyntaxKind, ts.SyntaxKind])[]) =>
      ranges.flatMap(([first, last]) =>
        Array.from({ length: last - first + 1 }, (_, at) => first + at)).sort((a, b) => a - b);
    const keys = (table: ReadonlyMap<ts.SyntaxKind, unknown>) =>
      [...table.keys()].sort((a, b) => a - b);
    const K = ts.SyntaxKind;
    // Statements: TypeScript's run of them, their parts named refused (never one at top level).
    expect(keys(STATEMENTS)).toEqual(kinds([K.Block, K.MissingDeclaration]));
    // Expressions: its run of them, its literals and JSX, and the tokens that stand as one
    // (`parsePrimaryExpression`).
    expect(keys(EXPRESSIONS)).toEqual(kinds(
      [K.ArrayLiteralExpression, K.SatisfiesExpression], [K.FirstLiteralToken, K.LastLiteralToken],
      [K.JsxElement, K.JsxNamespacedName], [K.Identifier, K.PrivateIdentifier],
      [K.NullKeyword, K.NullKeyword], [K.TrueKeyword, K.TrueKeyword],
      [K.FalseKeyword, K.FalseKeyword], [K.ThisKeyword, K.ThisKeyword],
      [K.SuperKeyword, K.SuperKeyword], [K.ImportKeyword, K.ImportKeyword]));
    // Members: `parseObjectLiteralElement`'s and `parseClassElement`'s.
    expect(keys(MEMBERS)).toEqual(kinds(
      [K.PropertyAssignment, K.SpreadAssignment], [K.PropertyDeclaration, K.PropertyDeclaration],
      [K.MethodDeclaration, K.SetAccessor], [K.IndexSignature, K.IndexSignature],
      [K.SemicolonClassElement, K.SemicolonClassElement],
      [K.MissingDeclaration, K.MissingDeclaration]));
  });

  // Each way found to run code at load past the rule before it read every part of a value
  // (review 6167b), and each found since by trying: every one is seen.
  it.each([
    // A template's span, a computed key, a regex's or a symbol's text: each made a primitive.
    "const T = `${f()}`;",
    "const T = `${window}`;",
    "import { x } from 'pkg'; const T = `${x}`;",
    "import x from './x.json'; const T = `${x}`;",
    "import id from './i.json' with { type: 'json' }; export const O = id.first;",
    "const O = Object.freeze({ a: 1 }); const T = `${O}`;",
    "function f() { return 1; } const T = `${f}`;",
    "class K {} const T = `${K}`;",
    "const T = `${O.b}`; const O = Object.freeze({ a: 1 });",
    "function g() {} const S = Object.freeze({ k: g });\n" +
      "const R = Object.freeze({ k: 'y', ...S }); const T = `${R.k}`;",
    "const K = Object.freeze({ [f()]: 1 });",
    "const K = Object.freeze({ [`${f()}`]: 1 });",
    "const R = new RegExp(`${f()}`);",
    "const R = new RegExp(SOURCE);",
    "const A = `${B}`; const B = `${A}`;",
    "const S = Symbol(`${f()}`);",
    "const N = +O;",
    "const N = -f();",
    "const B = A == B2;",
    "const N = 1 + f();",
    // A class: its heritage, a computed member name, a decorator, a static hook.
    "class C extends mixin() {}",
    "class C extends Base.Inner {}",
    "class C { [f()]() {} }",
    "class C { static [f()] = 1; }",
    "class C { [`${f()}`] = 1; }",
    "@sealed class C {}",
    "class C { @logged m() {} }",
    "class C { m(@inject x: string) { return x; } }",
    "class C { constructor(@inject x: string) {} }",
    "class C { static toString() { return f(); } }",
    "class C { static valueOf = () => f(); }",
    "class C { static [Symbol.toPrimitive]() { return f(); } }",
    "const NAME = `to${'String'}`; class C { static [NAME]() {} }",
    // An assignment, compound or logical, and an operator that runs a hook or a trap.
    "const B = (A += 1);",
    "const B = (A ||= 1);",
    "const B = (A ??= 1);",
    "const B = 'a' in O;",
    "const B = O instanceof C;",
    // A literal that holds a hook, a getter, or a prototype.
    "const O = Object.freeze({ toString() { return f(); } });",
    "const O = Object.freeze({ valueOf: () => f() });",
    "const O = Object.freeze({ __proto__: P });",
    "const O = Object.freeze({ [Symbol.toPrimitive]: () => f() });",
    "const O = Object.freeze({ get x() { return f(); } });",
    "const O = Object.freeze({ set x(v: number) { f(); } });",
    "const NAME = `to${'String'}`; const O = Object.freeze({ [NAME]: () => f() });",
    "const O = Object.freeze({ a = f() });",
    // A built-in's name bound by the module.
    "function Symbol(x: string) { return x; } const S = Symbol('a');",
    "import { RegExp } from 'shim'; const R = new RegExp('a');",
    "import { Object } from 'shim'; const O = Object.freeze({});",
    "const F = Object.freeze?.({});",
    "const F = Object?.freeze({});",
    // A spread of what may hold a getter, and a pattern that reads what it takes apart.
    "import { BASE } from 'pkg'; const D = Object.freeze({ ...BASE });",
    "const BASE = f(); const D = Object.freeze({ ...BASE });",
    "const D = Object.freeze([...LIST]);",
    "const { a } = CONFIG;",
    "const [a] = LIST;",
    // A call, a read, a kind no table allows.
    "const T = tag`a`;",
    "const V = void f();",
    "const T = typeof f();",
    "const C2 = cond ? f() : 1;",
    "const P = import('pkg');",
    "const K = class { static { f(); } };",
    "const enum E { A = f() }",
    "export default f();",
    "export default Object.freeze({ get x() { return f(); } });",
    "import x = require('pkg');",
    "namespace N { f(); }",
    "using r = open();",
    "label: f();",
  ])("sees code run at load: %s", (source) => {
    expect(moduleState("probe.ts", source)).not.toEqual([]);
  });

  it("reads a name back through its imports to what made it, in every src/", () => {
    const run = (files: Record<string, string>) =>
      unexempted(new Map(Object.entries(files)), []);
    // A primitive another src/ made, by name, through a re-export, or whole.
    expect(run({ "w/src/a.ts": "export const X = 'x';\nexport const R = Object.freeze({ k: 1 });",
                 "w/src/b.ts": "export { X as Y } from './a';\nexport * from './a';",
                 "v/src/c.ts": "import { X } from '../../w/src/a';\nimport { Y, R } from " +
                               "'../../w/src/b.ts';\nimport * as A from '../../w/src/a';\n" +
                               "export const T = `${X}${Y}${A.X}${R.k}${A.R.k}`;" })).toEqual([]);
    // What came from outside, a function, a class or a record, however it is passed along.
    expect(run({ "w/src/a.ts": "import { x } from 'pkg';\nexport const X = x;\n" +
                               "export class K {}\nexport function f() { return 1; }\n" +
                               "export const R = Object.freeze({ k: x });",
                 "w/src/b.ts": "export { x } from 'pkg';",
                 "w/src/c.ts": "import { X, K, f, R } from './a';\nimport { x } from './b';\n" +
                               "export const T = `${X}`;\nexport const U = `${K}`;\n" +
                               "export const V = `${f}`;\nexport const W = `${R.k}`;\n" +
                               "export const Z = `${x}`;\nexport const Q = `${R}`;" }))
      .toEqual([..."TUVWZQ"].map((name, at) =>
        `w/src/c.ts:${at + 3}: ${name} holds a value made at load or one that changes`));
    // A file outside every src/, and a cycle, read as nothing.
    expect(run({ "w/src/a.ts": "import { X } from '../lib/x';\nexport const T = `${X}`;",
                 "w/lib/x.ts": "export const X = 'x';" })[0])
      .toBe("w/src/a.ts:2: T holds a value made at load or one that changes");
    expect(run({ "w/src/a.ts": "import { Y } from './b';\nexport const X = `${Y}`;",
                 "w/src/b.ts": "import { X } from './a';\nexport const Y = `${X}`;" }))
      .toHaveLength(2);
  });

  it.each([
    "const LIMIT = 10 * 1024;",
    "const NAME = `a` + 'b';",
    "export const LIST: readonly string[] = Object.freeze(['a', Object.freeze(['b'])]);",
    "const TABLE = Object.freeze({ a: 1, b: -2, c: Object.freeze({ d: true }) });",
    "const RE = /^[a-z]+$/u;",
    "const MAX = 8; const WIDE = new RegExp(`^[a-z]{1,${MAX}}$`, 'u');",
    "const PLAIN = new RegExp('^a+$');",
    "const f = (x: number) => x + 1;",
    "class Store { static readonly NAME = 'store'; #rows = new Map(); }",
    "const enum Lane { Todo, Done }",
    "declare const injected: string;",
    "export { Store } from './store';",
    "type T = { a: string };",
    "export function f() { return globalThis.crypto.randomUUID === undefined; }",
    "export function f(x: { self: number }) { return x.self + 1; }",
    "type G = typeof globalThis;",
    "export function f(n: number) { return Math.max(n, 0) + Number.parseInt('1', 10); }",
    "export class Refused extends Error {}",
    "export function f(x: unknown) { return x instanceof Map ? new Map() : JSON.stringify(x); }",
    "export function f() { crypto.getRandomValues(new Uint8Array(8)); return crypto.randomUUID(); }",
    "export function f(x: string[]) { return x.map(Number); }",
    "export function f() { console.error('failed'); }",
    "export const LIST = Object.freeze(['a', 'b']);",
    "export const KEYS = Object.freeze({ Math: 1, console: 2 });",
    "export function f(o: { Math: number }) { return o.Math + typeof Math; }",
    "export function f(x: object) { return Object.freeze({ ...x }); }",
    "const BASE = Object.freeze({ a: 1 });\n" +
      "const DERIVED = Object.freeze({ ...BASE, usage: Object.freeze([]), served: null });",
    "const KEY = Symbol(\"the binder's rebinder\");",
    // A primitive read back through a frozen record or a JSON module's data, and a key or a
    // class read in full.
    "import id from './i.json' with { type: 'json' };\nexport const H = `https://${id.host}`;",
    "const O = Object.freeze({ a: 1, b: Object.freeze(['x']) });\n" +
      "const T = `${O.a}${O.b[0]}`;",
    "const NAME = 'a'; const O = Object.freeze({ [NAME]: () => 1, [Symbol.iterator]: null });",
    "const NAME = `a${1}`; const O = Object.freeze({ [NAME]: 'x' });",
    "const KEY = 'k'; class C { static readonly [KEY] = 1; *[Symbol.iterator]() {} }",
    "export class D extends Base<string> { toString() { return 'd'; } }",
    "export const N = -1 + 2 * 3 / 4;",
    "const A = 'a'; const B = A === 'a' && !A;",
    "const A = 1; const B = A == 1 || A != 2 || A < 2;",
  ])("allows %s", (source) => {
    expect(moduleState("probe.ts", source)).toEqual([]);
  });
});
