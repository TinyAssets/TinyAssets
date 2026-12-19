/**
 * The postmaster Worker's source reaches no binding of the owner's world but the owner
 * objects, and no storage: its banned names (`rules.ts`), held over its whole import closure
 * by the platform's isolation checker (`ci/kit/imports.ts`). What it may import is the layer
 * table's (`ci/kit/layers.ts`).
 */
import { describe, expect, it } from "vitest";

import { closure, isolationTests } from "../../ci/kit/imports";

import { IMPORTS } from "./rules";

isolationTests(IMPORTS, {
  sees: [
    ["the files Worker", "export const f = (env: { FILES: unknown }) => env.FILES;"],
    ["the gateway", "export const g = (env: { GATEWAY: unknown }) => env.GATEWAY;"],
    ["the sandbox Worker", "export const s = (env: { SANDBOX: unknown }) => env.SANDBOX;"],
    ["storage", "export const s = (ctx: { storage: unknown }) => ctx.storage;"],
    ["process", "export const p = () => process;"],
    ["a dynamic import", "export const f = () => import('./index');"],
    ["a type import by path", "export type T = import('../../owner/src/owner-do').OwnerDO;"],
  ],
  allows: [
    ["the runtime and the contract's binding", "postmaster/src/probe.ts", [
      "import { WorkerEntrypoint } from 'cloudflare:workers';",
      "import { visitorBinding } from '../../contract/src/binding';",
      "export const f = (env: { OWNER: unknown }) => env.OWNER;",
    ].join("\n")],
  ],
});

describe("postmaster isolation guards", () => {
  it("reach only the postmaster's own sources and the contract, no other Worker's", () => {
    const reached = [...closure("postmaster").keys()];
    expect(reached).toEqual(expect.arrayContaining(["postmaster/src/index.ts",
                                                    "contract/src/binding.ts"]));
    expect(reached.filter((path) => !/^(?:postmaster|contract)[/]src[/]/.test(path))).toEqual([]);
  });
});
