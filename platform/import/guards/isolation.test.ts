/**
 * The importer reaches no Worker, names no Node module beyond the few it uses, loads none at run
 * time and names nothing that builds code from text: its banned names (`rules.ts`), held over
 * its whole import closure by the platform's isolation checker (`ci/kit/imports.ts`). That it
 * reads the contract, and of a
 * Worker's `src` only the owner's names its layer lists (the starter's package, and the files
 * plane its census writes each tree through, never the index's charge), is the layer table's
 * (`ci/kit/layers.ts`). It is a job: no Worker's source guard walks it, and it walks none.
 * SQL's `load_extension()` is text no name ban sees: Node keeps it closed, held below on the
 * job's exact Node.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { reach, isolationTests } from "../../ci/kit/imports";
import { PLATFORM } from "../../ci/paths";
import { workerSources } from "../../ci/kit/sources";

import { IMPORTS } from "./rules";

isolationTests(IMPORTS, {
  sees: [
    ["the network", "export const f = () => fetch('https://example.com');"],
    ["the network as the global's member",
     "export const f = () => globalThis.fetch('https://example.com');"],
    ["the network as the global's member, in parentheses",
     "export const f = (u: string) => (globalThis).fetch(u);"],
    ["the network through an alias of the global object",
     "const g = globalThis;\nexport const f = (u: string) => g.fetch(u);"],
    ["the network through Node's name of the global object, typed over",
     "export const f = (u: string) => (global as typeof globalThis).fetch(u);"],
    ["the network as a member read by its name in a string",
     "export const f = (u: string) => (self as any)['fetch'](u);"],
    ["an owner's object", "export const f = (n: { getByName: unknown }) => n.getByName;"],
    ["a Node module it has no use for", "import { request } from 'node:https';"],
    ["a socket module by its bare name", "import { request } from 'https';"],
    ["a socket module re-exported by its bare name", "export { connect } from 'net';"],
    ["a socket module imported for its effects alone", "import 'tls';"],
    ["a socket module imported whole", "import * as n from 'net';\nexport const c = n.connect;"],
    ["a socket module re-exported whole", "export * from 'http2';"],
    ["child processes", "import { spawnSync } from 'node:child_process';"],
    ["a module loader, and a socket module by its name through it", [
      "import { createRequire } from 'node:module';",
      "export const f = (u: string) => createRequire(import.meta.url)('https').request(u);",
    ].join("\n")],
    ["code built from text by vm",
     "import { runInThisContext } from 'node:vm';\nexport const f = (s: string) => " +
     "runInThisContext(s);"],
    ["code built from text in a worker", [
      "import { Worker } from 'node:worker_threads';",
      "export const f = (s: string) => new Worker(s, { eval: true });",
    ].join("\n")],
    ["code built from text by the inspector",
     "import { Session } from 'node:inspector';\nexport const s = new Session();"],
    ["DNS, a socket of its own",
     "import { resolveTxt } from 'node:dns';\nexport const f = (h: string) => " +
     "resolveTxt(h, () => 0);"],
    ["DNS's promises, by its bare name",
     "import { resolveTxt } from 'dns/promises';\nexport const f = (h: string) => resolveTxt(h);"],
    ["a native library loaded into SQLite", [
      "import { DatabaseSync } from 'node:sqlite';",
      "export const f = (p: string) => new DatabaseSync(':memory:', { allowExtension: true })",
      "  .loadExtension(p);",
    ].join("\n")],
    ["a native library loaded into SQLite, its option built from text", [
      "import { DatabaseSync } from 'node:sqlite';",
      "export const f = (p: string) =>",
      "  new DatabaseSync(':memory:', JSON.parse('{\"allowExtension\":true}')).loadExtension(p);",
    ].join("\n")],
    ["SQLite's extension loading switched on, on an open database",
     "export const f = (d: { enableLoadExtension(on: boolean): void }) => " +
     "d.enableLoadExtension(true);"],
    ["a socket module loaded by its name at run time",
     "export const f = (u: string) => process.getBuiltinModule('https').request(u);"],
    ["a module loaded by its name at run time, off a process object it is handed",
     "export const f = (p: { getBuiltinModule(n: string): any }) => p.getBuiltinModule('https');"],
    ["Node's process object outside its entry script",
     "export const f = () => process.binding('spawn_sync');"],
    ["code built from text by eval", "export const f = (s: string) => eval(s);"],
    ["code built from text by Function", "export const f = (s: string) => new Function(s);"],
    ["the global object reached by code, through Function",
     "export const f = (u: string) => Function('return this')().fetch(u);"],
    ["the global object reached by code, through an indirect eval",
     "export const f = (u: string) => (0, eval)('globalThis').fetch(u);"],
    ["eval as the global's member", "export const f = (s: string) => globalThis['eval'](s);"],
    ["the Function constructor off an arrow function",
     "export const f = (u: string) => (() => 0).constructor('return this')().fetch(u);"],
    ["the Function constructor off an array, by two reads",
     "export const f = (u: string) => [].constructor.constructor('return this')().fetch(u);"],
    ["the Function constructor off the global object",
     "export const f = (u: string) => globalThis.constructor.constructor('return this')()" +
     ".fetch(u);"],
    ["the async function constructor off a function's prototype",
     "export const f = () => Object.getPrototypeOf(async function () {}).constructor('return 1');"],
    ["the Function constructor off a function it holds",
     "const g = () => 0;\nexport const f = (s: string) => g.constructor(s);"],
    ["the Function constructor read by its name in a string",
     "export const f = (s: string) => ({} as any)['constructor']['constructor'](s);"],
    ["a dynamic import", "export const f = () => import('./census');"],
    ["a type import by path", "export type T = import('../owner/src/files').Files;"],
  ],
  allows: [
    ["its own modules, the contract it reads, and the Node modules it uses, in either spelling",
     "import/probe.ts", [
       "import { readFileSync } from 'node:fs';",
       "import { join } from 'path';",
       "import { Buffer } from 'node:buffer';",
       "import { DatabaseSync } from 'node:sqlite';",
       "import { inlineId } from '../contract/src/content';",
       "import { survey } from './survey';",
     ].join("\n")],
    ["its own module named as one of Node's", "import/probe.ts",
     "import { connect } from './net';\nexport * from '../import/tls';"],
    ["the network in its staging step alone", "import/stage.ts",
     "export const f = (r: Request) => fetch(r);"],
    ["an object's own member named as the global (the files plane's chunk read)",
     "import/probe.ts", [
       "export class C { fetch(): number { return 1; } }",
       "export const f = (c: C) => c.fetch();",
       "export const g = { fetch: 1 };",
       "export const h = (window: { fetch(): number }) => window.fetch();",
     ].join("\n")],
    ["an object's own members named as code's globals", "import/probe.ts", [
      "export const g = { eval: 1, Function: 2 };",
      "export const h = (o: typeof g) => o.eval + o.Function;",
    ].join("\n")],
    ["a class's own constructor, and a plain object told by its prototype", "import/probe.ts", [
      "export class C { constructor(readonly n: number) {} }",
      "export const c = new C(1);",
      "export const plain = (v: object) => Object.getPrototypeOf(v) === Object.prototype;",
    ].join("\n")],
    ["the socket modules' bare names as data (a URL's scheme, a transport, a check)",
     "import/probe.ts", [
       "export const https = (u: string) => new URL(u).protocol === 'https:';",
       "export const way = (w: string) => w === 'http' || w === 'https';",
       "export const check = { https, net: 1, tls: 2 };",
       "export const ok = check.https('https://example.com');",
     ].join("\n")],
    ["Node's process object in its entry script", "import/cli.ts",
     "export const main = () => { process.exitCode = process.argv.length > 2 ? 0 : 2; };"],
  ],
});

describe("the importer", () => {
  it("is walked from its own scripts, not its guards or config, and by no Worker's source guard",
     () => {
    const reached = [...reach(IMPORTS).keys()];
    expect(reached.filter((path) => path.startsWith("import/guards/") || path.includes("config")))
      .toEqual([]);
    expect([...workerSources().keys()].filter((path) => path.startsWith("import/"))).toEqual([]);
  });
});

// Node switches extension loading on by `SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION`, which opens
// SQLite's C call alone (`loadExtension`), whatever Node's docs say of the SQL function.
describe("SQL's load_extension(), with SQLite's extension loading switched on", () => {
  const MISSING = "/nonexistent/ta-import-probe.so";
  const opened = {
    "by the option": () => new DatabaseSync(":memory:", { allowExtension: true }),
    "by the option and enableLoadExtension": () => {
      const db = new DatabaseSync(":memory:", { allowExtension: true });
      db.enableLoadExtension(true);
      return db;
    },
  };

  // window.sh pulls node:<.node-version> as the job's image, and CI's legs run on that file.
  it("runs on the job's exact Node (the platform's .node-version)", () => {
    expect(readFileSync(join(PLATFORM, ".node-version"), "utf8"),
           "run the tests on platform/.node-version's Node (`fnm use` or `nvm use` in platform/)")
      .toBe(`${process.versions.node}\n`);
  });

  for (const [how, open] of Object.entries(opened)) {
    it(`is not authorized, switched on ${how}`, () => {
      const db = open();
      try {
        // The switch is on: the method reaches the file system, and misses the file.
        expect(() => db.loadExtension(MISSING)).toThrow(/cannot open shared object/);
        expect(() => db.exec(`SELECT load_extension('${MISSING}')`)).toThrow(/^not authorized$/);
      } finally {
        db.close();
      }
    });
  }
});
