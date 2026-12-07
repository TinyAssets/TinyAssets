/**
 * The importer reaches no Worker, starts no process, opens no socket of its own and builds no
 * code from text: its banned names (`rules.ts`), held over its whole import closure by the
 * platform's isolation checker (`ci/kit/imports.ts`). That it reads the contract, and of a
 * Worker's `src` only the owner's names its layer lists (the starter's package, and the files
 * plane its census writes each tree through, never the index's charge), is the layer table's
 * (`ci/kit/layers.ts`). It is a job: no Worker's source guard walks it, and it walks none.
 */
import { describe, expect, it } from "vitest";

import { reach, isolationTests } from "../../ci/kit/imports";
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
    ["child processes", "import { spawnSync } from 'node:child_process';"],
    ["code built from text by eval", "export const f = (s: string) => eval(s);"],
    ["code built from text by Function", "export const f = (s: string) => new Function(s);"],
    ["the global object reached by code, through Function",
     "export const f = (u: string) => Function('return this')().fetch(u);"],
    ["the global object reached by code, through an indirect eval",
     "export const f = (u: string) => (0, eval)('globalThis').fetch(u);"],
    ["eval as the global's member", "export const f = (s: string) => globalThis['eval'](s);"],
    ["a dynamic import", "export const f = () => import('./census');"],
    ["a type import by path", "export type T = import('../owner/src/files').Files;"],
  ],
  allows: [
    ["its own modules, the contract it reads, and Node's file system and SQLite",
     "import/probe.ts", [
       "import { readFileSync } from 'node:fs';",
       "import { DatabaseSync } from 'node:sqlite';",
       "import { inlineId } from '../contract/src/content';",
       "import { survey } from './survey';",
     ].join("\n")],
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
