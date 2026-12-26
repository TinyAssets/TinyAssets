/**
 * The postmaster Worker's source reaches no binding of the owner's world but the owner
 * objects, and no storage: its banned names and the modules it never reaches (`rules.ts`),
 * held over its whole import closure by the platform's isolation checker
 * (`ci/kit/imports.ts`). What it may import is the layer table's (`ci/kit/layers.ts`).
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
    ["the files Worker's contract", "import { namespace } from '../../contract/src/files';"],
    ["the files Worker's contract, spelled another way",
     "import { namespace } from './../../contract/src/../src/files.ts';"],
    ["the files Worker's types", "import type { ChunkStore } from '../../contract/src/files';"],
    ["the files Worker's contract, re-exported", "export * from '../../contract/src/files';"],
    ["the files Worker's contract, by its workspace's package",
     "import { namespace } from '@tinyassets/contract/src/files.ts';"],
    ["the codemode Worker's contract", "import type { CodemodeWorker } from " +
     "'../../contract/src/codemode';"],
    ["an object's migrations", "import { migrationDigest } from '../../contract/src/migrate';"],
  ],
  allows: [
    ["the runtime and the contract's binding", "postmaster/src/probe.ts", [
      "import { WorkerEntrypoint } from 'cloudflare:workers';",
      "import { visitorBinding } from '../../contract/src/binding';",
      "export const f = (env: { OWNER: unknown }) => env.OWNER;",
    ].join("\n")],
    ["the owner's doors, and a contract module beside the files Worker's",
     "postmaster/src/probe.ts", [
       "import type { OwnerDoors } from '../../contract/src/owner-doors';",
       "import { FILE_DEFAULTS } from '../../contract/src/file-defaults';",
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
