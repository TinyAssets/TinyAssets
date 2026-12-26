/**
 * One import-layer table over every file (`ci/kit/layers.ts`): every script under `platform/`
 * and `scripts/` is in exactly one layer, by its path; each of its imports, by every way one
 * module names another, lands where its layer may import; and so does each workflow's inline
 * module. The only exceptions are what each workspace owes (`<workspace>/guards/rules.ts`'s
 * `OWED`), exactly: an import no workspace owes fails, and so does an owed one that no longer
 * holds (`ci/kit/owed.ts`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

import { describe, expect, it } from "vitest";

import { closure, inlineImports, layerProblems, layersOf, loadsOf, mainOf, packageNames,
         pathOf, repoLinks, repoScripts, treeLoads }
  from "../kit/imports";
import { INLINE, type Layer, LAYERS, type WorkerAlso } from "../kit/layers";
import { type Owed, owedLists, ratchet, unheld } from "../kit/owed";
import { PLATFORM, REPO } from "../paths";
import { workerFolders } from "../wrangler";
import { actionFiles, workflowNames } from "../workflows";

const WORKERS = workerFolders();
const OWED = await owedLists();

/** Every workflow and composite action, by its path from the repository root, with its text. */
const steps = () => new Map([...workflowNames().map((name) => `.github/workflows/${name}`),
                             ...actionFiles()]
  .map((path) => [path, readFileSync(join(REPO, path), "utf8")] as const));

/** The table over the tree, run once for the tests that read it. */
let report: ReturnType<typeof layerProblems> | undefined;
const tree = () => report ??= layerProblems({ files: repoScripts(), workflows: steps(),
                                              workers: WORKERS });

/** What the table finds over `files` (and `workflows`), by paths from the repository root. */
function found(files: Record<string, string>, workflows: Record<string, string> = {}): string[] {
  const { unplaced, violations } = layerProblems({
    files: new Map(Object.entries(files)), workflows: new Map(Object.entries(workflows)),
    workers: WORKERS });
  return [...unplaced, ...violations.map((each) => each.what)];
}

/** A workflow whose one step runs `run`, in `dir` when one is given. */
const workflow = (run: string, dir?: string) => [
  "on: push", "jobs:", "  probe:", "    runs-on: ubuntu-latest", "    steps:",
  ...(dir === undefined ? ["      - run: |"]
    : [`      - working-directory: ${dir}`, "        run: |"]),
  ...run.split("\n").map((line) => `          ${line}`),
].join("\n");

describe("the import layers", () => {
  it("place every script under platform/ and scripts/ in exactly one layer", () => {
    expect(repoScripts().size).toBeGreaterThan(400);
    expect(tree().unplaced).toEqual([]);
    expect(repoLinks()).toEqual([]);
  });

  it("have every layer state its packages: a list, or unlisted with its reason", () => {
    const stated = (layer: Layer) => {
      const reason = (layer.packages as { unlisted?: unknown } | undefined)?.unlisted;
      return Array.isArray(layer.packages) || (typeof reason === "string" && reason.trim() !== "");
    };
    expect([...LAYERS, INLINE].filter((layer) => !stated(layer)).map((layer) => layer.name))
      .toEqual([]);
  });

  it("name only what is used: each listed package, and each Worker's own and its key", () => {
    expect(tree().unused).toEqual([]);
  });

  it("find every import where its layer may import it, but for exactly what is owed", () => {
    expect(ratchet("layers", tree().violations, OWED)).toEqual([]);
    expect(unheld(OWED)).toEqual([]);
  });

  it("leave a path no other name: no alias, no tsconfig paths, no package imports", () => {
    const tsconfig = JSON.parse(readFileSync(join(PLATFORM, "tsconfig.json"), "utf8")) as
      { compilerOptions: Record<string, unknown> };
    expect(Object.keys(tsconfig.compilerOptions)
      .filter((key) => ["paths", "baseUrl", "rootDirs"].includes(key))).toEqual([]);
    const words: readonly (readonly [string, RegExp])[] = [
      ["vitest.config.ts", /\balias\b/], ["wrangler.jsonc", /"alias"/], ["package.json", /"imports"/]];
    expect(["", ...readdirSync(PLATFORM)].flatMap((ws) => words
      .filter(([name, word]) => existsSync(join(PLATFORM, ws, name))
                                && word.test(readFileSync(join(PLATFORM, ws, name), "utf8")))
      .map(([name]) => join(ws, name)))).toEqual([]);
  });

  it("read a workflow's inline module, its shell quoting undone, in its step's folder", () => {
    expect(inlineImports(workflow(
      "node --input-type=module -e \\\n  \"import { x } from './a.ts'; console.log(\\\"$X\\\");\"",
      "platform"))).toEqual([
      { dir: "platform", code: "import { x } from './a.ts'; console.log(\"$X\");" },
      { dir: "platform", code: 'import "./a.ts";' }]);
  });

  const OWNER_DO = "platform/owner/src/owner-do.ts";
  it.each([
    ["the importer, or another workspace's guards, reaching the deploy facts", {
      "platform/import/probe.ts": 'import { f } from "../deploy/facts";',
      "platform/owner/guards/probe.test.ts": 'import { f } from "../../deploy/facts";' },
     ["platform/import/probe.ts imports platform/deploy/facts.ts",
      "platform/owner/guards/probe.test.ts imports platform/deploy/facts.ts"]],
    ["a runner import of the owner's source", {
      "platform/sandbox/runner/probe.ts": 'import { x } from "../../owner/src/owner-do";' },
     [`platform/sandbox/runner/probe.ts imports ${OWNER_DO}`]],
    ["a runner import of the probes", {
      "platform/sandbox/runner/probe.ts": 'import { plan } from "./probes";\nimport "./route";' },
     ["platform/sandbox/runner/probe.ts imports platform/sandbox/runner/probes.ts",
      "platform/sandbox/runner/probe.ts imports platform/sandbox/runner/route.ts"]],
    ["the runner's core reaching its sandbox shell", {
      "platform/sandbox/runner/core/probe.ts":
        'import { take } from "../users";\nimport { SANDBOX } from "../sandbox";' },
     ["platform/sandbox/runner/core/probe.ts imports platform/sandbox/runner/users.ts",
      "platform/sandbox/runner/core/probe.ts imports platform/sandbox/runner/sandbox.ts"]],
    ["the runner's core reaching a package, or the sandbox's sender", {
      "platform/sandbox/runner/core/probe.ts":
        'import { Agent } from "undici";\nimport { trustedFetch } from "../send";' },
     ["platform/sandbox/runner/core/probe.ts imports undici",
      "platform/sandbox/runner/core/probe.ts imports platform/sandbox/runner/send.ts"]],
    ["the device's runner reaching the sandbox's sender's package", {
      "platform/desktop/runner/probe.ts": 'import { Agent } from "undici";' },
     ["platform/desktop/runner/probe.ts imports undici"]],
    ["the sandbox's runner reaching a package not its own", {
      "platform/sandbox/runner/probe.ts": 'import { net } from "electron";' },
     ["platform/sandbox/runner/probe.ts imports electron"]],
    ["the probes reaching a package not theirs", {
      "platform/sandbox/runner/route.ts": 'import { Agent } from "undici";' },
     ["platform/sandbox/runner/route.ts imports undici"]],
    ["the template reaching a package not its own", {
      "platform/sandbox/template/probe.ts": 'import { Agent } from "undici";' },
     ["platform/sandbox/template/probe.ts imports undici"]],
    ["a Worker's source reaching a package not its own", {
      "platform/doors/src/probe.ts": 'import { Agent } from "undici";' },
     ["platform/doors/src/probe.ts imports undici"]],
    ["a Worker's source reaching a package another Worker bundles", {
      "platform/doors/src/probe.ts": 'import { getModels } from "@earendil-works/pi-ai/models";',
      "platform/files/src/probe.ts": 'import { x } from "agents/lifecycle";' },
     ["platform/doors/src/probe.ts imports @earendil-works/pi-ai/models",
      "platform/files/src/probe.ts imports agents/lifecycle"]],
    ["the owner Worker's entry reaching any package", {
      "platform/owner/src/index.ts": 'import { DurableObject } from "cloudflare:workers";' },
     ["platform/owner/src/index.ts imports cloudflare:workers"]],
    ["the desktop app reaching a package not its own", {
      "platform/desktop/app/probe.ts": 'import { Agent } from "undici";' },
     ["platform/desktop/app/probe.ts imports undici"]],
    ["the device's install and helper reaching a package not theirs", {
      "platform/desktop/helper/probe.ts": 'import { Agent } from "undici";' },
     ["platform/desktop/helper/probe.ts imports undici"]],
    ["the runner's core taking the wire's root-only paths, or all of it", {
      "platform/sandbox/runner/core/probe.ts": [
        'import { COMMAND, STATE_DIR as at } from "../protocol";',
        'export { INBOX } from "../protocol";', 'import * as wire from "../protocol";',
        'export type T = import("../protocol").LeaseFile;',
      ].join("\n") },
     ["platform/sandbox/runner/core/probe.ts imports STATE_DIR from " +
        "platform/sandbox/runner/protocol.ts",
      "platform/sandbox/runner/core/probe.ts imports INBOX from " +
        "platform/sandbox/runner/protocol.ts",
      "platform/sandbox/runner/core/probe.ts imports all of platform/sandbox/runner/protocol.ts"]],
    ["a test reaching another Worker's source", {
      "platform/doors/test/probe.test.ts": 'import { x } from "../../owner/src/ledger";' },
     ["platform/doors/test/probe.test.ts imports platform/owner/src/ledger.ts"]],
    ["a test reaching another Worker's test", {
      "platform/doors/test/probe.test.ts": 'import { x } from "../../owner/test/support";' },
     ["platform/doors/test/probe.test.ts imports platform/owner/test/support.ts"]],
    ["a Worker's source reaching another's", {
      "platform/gateway/src/probe.ts": 'export { x } from "../../files/src/keys";' },
     ["platform/gateway/src/probe.ts imports platform/files/src/keys.ts"]],
    ["a Worker's source reaching its own tests", {
      "platform/owner/src/probe.ts": 'import { x } from "../test/support";' },
     ["platform/owner/src/probe.ts imports platform/owner/test/support.ts"]],
    ["each way one module names another, and a path out and back", {
      "platform/doors/src/probe.ts": [
        '/// <reference path="../../owner/src/launch.ts" />',
        'import type { OwnerDO } from "../../owner/src/owner-do";',
        'export type T = import("../../owner/src/ledger").Ledger;',
        'export const a = () => import("../../owner/src/runs");',
        'export const b = require("../../owner/src/grants");',
        'import c = require("../../owner/src/bodies");',
        'export { d } from "./../src/../../owner/src/inbound";',
      ].join("\n") },
     ["platform/doors/src/probe.ts imports platform/owner/src/launch.ts",
      `platform/doors/src/probe.ts imports ${OWNER_DO}`,
      "platform/doors/src/probe.ts imports platform/owner/src/ledger.ts",
      "platform/doors/src/probe.ts imports platform/owner/src/runs.ts",
      "platform/doors/src/probe.ts imports platform/owner/src/grants.ts",
      "platform/doors/src/probe.ts imports platform/owner/src/bodies.ts",
      "platform/doors/src/probe.ts imports platform/owner/src/inbound.ts",
      "platform/doors/src/probe.ts loads a module at run time, by import() or require()"]],
    ["a computed module and an absolute path in a Worker's source", {
      "platform/doors/src/probe.ts":
        'export const f = (n: string) => import(n);\nimport x from "/etc/x.js";' },
     ["platform/doors/src/probe.ts imports /etc/x.js",
      "platform/doors/src/probe.ts imports a computed module",
      "platform/doors/src/probe.ts loads a module at run time, by import() or require()"]],
    ["the proofs' mint imported but by the runner and the proofs' check", {
      "platform/owner/src/ledger.ts": 'import { mintProof } from "./proof-mint";',
      "platform/owner/src/grants.ts": 'import type { isMinted } from "./proof-mint.ts";',
      "platform/owner/test/probe.test.ts": 'import { mintProof } from "../src/proof-mint";',
      "platform/owner/memory/probe.ts": 'export { mintProof } from "../src/proof-mint";',
      "platform/owner/guards/probe.test.ts": 'import "../src/proof-mint";',
      "platform/owner/src/owner-do.ts": 'import { mintProof } from "./proof-mint";',
      "platform/owner/src/door.ts": 'import { isMinted } from "./proof-mint";' },
     ["platform/owner/src/ledger.ts imports platform/owner/src/proof-mint.ts, which only " +
        `${OWNER_DO} and platform/owner/src/door.ts may import`,
      "platform/owner/src/grants.ts imports platform/owner/src/proof-mint.ts, which only " +
        `${OWNER_DO} and platform/owner/src/door.ts may import`,
      "platform/owner/test/probe.test.ts imports platform/owner/src/proof-mint.ts, which only " +
        `${OWNER_DO} and platform/owner/src/door.ts may import`,
      "platform/owner/memory/probe.ts imports platform/owner/src/proof-mint.ts, which only " +
        `${OWNER_DO} and platform/owner/src/door.ts may import`,
      "platform/owner/guards/probe.test.ts imports platform/owner/src/proof-mint.ts, which " +
        `only ${OWNER_DO} and platform/owner/src/door.ts may import`]],
    ["an owner module loading the runner or the mint at run time", {
      "platform/owner/src/ledger.ts": 'export const o = () => import("./owner-do");',
      "platform/owner/src/policy.ts":
        'export const m = async () => (await import("./proof-mint")).mintProof({});' },
     [`platform/owner/src/ledger.ts imports ${OWNER_DO}`,
      "platform/owner/src/ledger.ts loads a module at run time, by import() or require()",
      "platform/owner/src/policy.ts imports platform/owner/src/proof-mint.ts, which only " +
        `${OWNER_DO} and platform/owner/src/door.ts may import`,
      "platform/owner/src/policy.ts loads a module at run time, by import() or require()"]],
    ["an owner module importing the object's, as a type too; its entry and its tests may", {
      "platform/owner/src/runs.ts": 'import type { OwnerDO } from "./owner-do";',
      "platform/owner/src/launch.ts": 'export { SANDBOX_DOORS } from "./owner-do.ts";',
      "platform/owner/src/index.ts": 'export { OwnerDO } from "./owner-do";',
      "platform/owner/test/probe.test.ts": 'import { ownerStores } from "../src/owner-do";',
      "platform/owner/memory/probe.ts": 'import { ownerStores } from "../src/owner-do";' },
     [`platform/owner/src/runs.ts imports ${OWNER_DO}`,
      `platform/owner/src/launch.ts imports ${OWNER_DO}`]],
    ["the contract reaching a Worker, the source records, a package and Node's file system", {
      "platform/contract/src/probe.ts": [
        'import { x } from "../../owner/src/ledger";',
        'import { c } from "../../sources/src/catalog";',
        'import { DurableObject } from "cloudflare:workers";',
        'import { readFileSync } from "node:fs";',
      ].join("\n") },
     ["platform/contract/src/probe.ts imports platform/owner/src/ledger.ts",
      "platform/contract/src/probe.ts imports platform/sources/src/catalog.ts",
      "platform/contract/src/probe.ts imports cloudflare:workers",
      "platform/contract/src/probe.ts imports node:fs"]],
    ["the source records reaching a file beside them that is none of theirs", {
      "platform/sources/src/probe.ts": 'import x from "../locks/pi/package.json";' },
     ["platform/sources/src/probe.ts imports platform/sources/locks/pi/package.json"]],
    ["the deploy kit reaching a Worker's source, and the test kit", {
      "platform/deploy/probe.ts":
        'import { x } from "../doors/src/config";\nimport "../ci/workers";' },
     ["platform/deploy/probe.ts imports platform/doors/src/config.ts",
      "platform/deploy/probe.ts imports platform/ci/workers.ts"]],
    ["the importer reaching a Worker's source", {
      "platform/import/probe.ts": 'import { x } from "../owner/src/ledger";' },
     ["platform/import/probe.ts imports platform/owner/src/ledger.ts"]],
    ["the importer taking the file index's charge, not the object that keeps it", {
      "platform/import/probe.ts":
        'import { INDEX_BYTES, recordBytes } from "../owner/src/manifest";\n' +
        'import { Files, INDEX_FULL } from "../owner/src/files";' },
     ["platform/import/probe.ts imports recordBytes from platform/owner/src/manifest.ts",
      "platform/import/probe.ts imports INDEX_FULL from platform/owner/src/files.ts"]],
    ["the ci kit reaching a Worker's source, and its guards one", {
      "platform/ci/probe.ts": 'import { x } from "../owner/src/ledger";',
      "platform/ci/guards/probe.test.ts": 'import { x } from "../../owner/src/ledger";' },
     ["platform/ci/probe.ts imports platform/owner/src/ledger.ts",
      "platform/ci/guards/probe.test.ts imports platform/owner/src/ledger.ts"]],
    ["the repository's scripts reaching the platform", {
      "scripts/probes/probe/heap.ts": 'import { x } from "../../../platform/contract/src/text";' },
     ["scripts/probes/probe/heap.ts imports platform/contract/src/text.ts"]],
    ["a workspace named by its package, and a name a package maps to a path", {
      "platform/doors/test/probe.test.ts": 'import { x } from "@tinyassets/owner/src/ledger";',
      "platform/gateway/src/probe.ts":
        'import type { OwnerDO } from "@tinyassets/owner/src/owner-do.ts";\nimport "#owner/x";' },
     ["platform/doors/test/probe.test.ts imports platform/owner/src/ledger.ts",
      `platform/gateway/src/probe.ts imports ${OWNER_DO}`,
      "platform/gateway/src/probe.ts imports #owner/x, a name its package maps to a path"]],
    ["a Worker's source, the contract and the runner reaching a test beside them", {
      "platform/gateway/src/probe.ts":
        'export * from "./relay.test";\nexport * from "../../contract/src/relay.test";',
      "platform/contract/src/probe.ts": 'export * from "./test/relay";',
      "platform/sandbox/runner/probe.ts": 'export * from "../../sources/src/relay.test";',
      "platform/gateway/src/relay.test.ts": "export {};",
      "platform/contract/src/relay.test.ts": "export {};",
      "platform/contract/src/test/relay.ts": "export {};",
      "platform/sources/src/relay.test.ts": "export {};" },
     ["platform/gateway/src/probe.ts imports platform/gateway/src/relay.test.ts",
      "platform/gateway/src/probe.ts imports platform/contract/src/relay.test.ts",
      "platform/contract/src/probe.ts imports platform/contract/src/test/relay.ts",
      "platform/sandbox/runner/probe.ts imports platform/sources/src/relay.test.ts"]],
    ["a test reaching the ci guards, and the ci guards a workspace's test and the release kit", {
      "platform/doors/test/probe.test.ts": 'export * from "../../ci/guards/fixtures/helper";',
      "platform/ci/guards/probe.test.ts":
        'export * from "../../owner/test/support";\nimport "../../deploy/facts";' },
     ["platform/doors/test/probe.test.ts imports platform/ci/guards/fixtures/helper.ts",
      "platform/ci/guards/probe.test.ts imports platform/owner/test/support.ts",
      "platform/ci/guards/probe.test.ts imports platform/deploy/facts.ts"]],
    ["a test, a memory leg and a tool computing a module, and a loader by another name", {
      "platform/owner/test/probe.test.ts": "export const f = (n: string) => import(n);",
      "platform/owner/memory/probe.mjs":
        'export const all = import.meta.glob("../../gateway/src/*.ts");',
      "platform/owner/probe.ts": [
        'import { createRequire } from "node:module";',
        "const load = createRequire(import.meta.url);",
        'export const a = load("../gateway/src/index.ts");',
        'export const b = createRequire(import.meta.url)("../files/src/keys.ts");',
      ].join("\n"),
      "platform/owner/other.ts": [
        'import module, { createRequire as make } from "node:module";',
        "const one = module.createRequire(import.meta.url), two = make(import.meta.url);",
        "const three = require, four = three;",
        'export const all = [one("../doors/src/tools.ts"), two("../doors/src/api.ts"),',
        '                    four("../doors/src/mcp.ts")];',
      ].join("\n"),
      "platform/doors/test/other.test.ts": [
        '/// <reference types="../../owner/src/launch" />',
        'import { vi } from "vitest";', 'vi.mock("../../owner/src/ledger");',
        'export const m = await vi.importActual("../../owner/src/runs");',
      ].join("\n") },
     ["platform/owner/test/probe.test.ts imports a computed module",
      "platform/owner/memory/probe.mjs imports a computed module",
      "platform/owner/probe.ts imports platform/gateway/src/index.ts",
      "platform/owner/probe.ts imports platform/files/src/keys.ts",
      "platform/owner/other.ts imports platform/doors/src/tools.ts",
      "platform/owner/other.ts imports platform/doors/src/api.ts",
      "platform/owner/other.ts imports platform/doors/src/mcp.ts",
      "platform/doors/test/other.test.ts imports platform/owner/src/launch.ts",
      "platform/doors/test/other.test.ts imports platform/owner/src/ledger.ts",
      "platform/doors/test/other.test.ts imports platform/owner/src/runs.ts"]],
    ["the importer and the source records reaching a socket, a thread and a package", {
      "platform/import/probe.ts": [
        'import net from "net";', 'import { Worker } from "node:worker_threads";',
        'import { request } from "undici";',
      ].join("\n"),
      "platform/sources/src/probe.ts": 'import { readFileSync } from "node:fs";' },
     ["platform/import/probe.ts imports net",
      "platform/import/probe.ts imports node:worker_threads",
      "platform/import/probe.ts imports undici",
      "platform/sources/src/probe.ts imports node:fs"]],
    ["the kits and the runner reaching their own guards and tests, and the probes the Worker", {
      "platform/ci/probe.ts": 'import "./guards/fixtures/helper";',
      "platform/deploy/probe.ts": 'import "./guards/canary.test";',
      "platform/sandbox/runner/probe.ts": 'import "./test/harness";',
      "platform/sandbox/runner/probes.ts": 'import "../src/control";' },
     ["platform/ci/probe.ts imports platform/ci/guards/fixtures/helper.ts",
      "platform/deploy/probe.ts imports platform/deploy/guards/canary.test.ts",
      "platform/sandbox/runner/probe.ts imports platform/sandbox/runner/test/harness.ts",
      "platform/sandbox/runner/probes.ts imports platform/sandbox/src/control.ts"]],
    ["the sandbox Worker reaching the E2B tools' calls, and E2B's client a Worker or a package", {
      "platform/sandbox/src/probe.ts": 'import "../e2b/transport";\nimport "../e2b/install";\n'
        + 'import "../e2b/admin";',
      "platform/sandbox/e2b/probe.ts": 'import "../src/e2b";\nimport "node:fs";',
      "platform/deploy/probe.ts": 'import "../sandbox/e2b/admin.ts";\n'
        + 'import "../sandbox/src/e2b.ts";',
      "platform/sandbox/template/probe.ts": 'import "../e2b/admin";\nimport "../src/e2b";' },
     ["platform/sandbox/src/probe.ts imports platform/sandbox/e2b/admin.ts",
      "platform/sandbox/e2b/probe.ts imports platform/sandbox/src/e2b.ts",
      "platform/sandbox/e2b/probe.ts imports node:fs",
      "platform/deploy/probe.ts imports platform/sandbox/src/e2b.ts",
      "platform/sandbox/template/probe.ts imports platform/sandbox/src/e2b.ts"]],
    ["a file in no layer, and one at the platform's top", {
      "platform/doors/lib/probe.ts": "export {};", "platform/probe.ts": "export {};" },
     ["platform/doors/lib/probe.ts is in no layer", "platform/probe.ts is in no layer"]],
  ])("sees %s", (_what, files, expected) => {
    expect(found(files)).toEqual(expected);
  });

  it.each([
    ["an inline import of the release kit's entry", workflow(
      "node --input-type=module -e \\\n  \"import { DARK_CONTROL } from './deploy/deploy.ts';\"",
      "platform"), [".github/workflows/probe.yml imports platform/deploy/deploy.ts"]],
    ["an inline import of a Worker's source, from the root", workflow(
      "node -p 'import(\"./platform/sandbox/src/e2b.ts\")'"),
     [".github/workflows/probe.yml imports platform/sandbox/src/e2b.ts"]],
    ["an inline import of anything by its path", workflow(
      "node --input-type=module -e \"import { REPO } from './ci/paths.ts';\"", "platform"),
     [".github/workflows/probe.yml imports platform/ci/paths.ts"]],
    ["an inline import after a cd", workflow(
      "cd platform\nnode -e \"import './deploy/deploy.ts'\""),
     [".github/workflows/probe.yml imports ./deploy/deploy.ts, which lands on no file"]],
    ["an inline module by another flag, and a computed one", workflow(
      "node --eval=\"import('./a.ts')\"\nnode -pe \"require('./b.ts')\"\n"
      + "deno eval \"import './c.ts'\"\nnode -e 'import(process.env.X)'"),
     [".github/workflows/probe.yml imports ./a.ts, which lands on no file",
      ".github/workflows/probe.yml imports ./b.ts, which lands on no file",
      ".github/workflows/probe.yml imports ./c.ts, which lands on no file",
      ".github/workflows/probe.yml imports a computed module"].sort()],
    ["a module on a step's standard input, and one written to a file", workflow(
      "node --input-type=module <<'EOF'\nimport { x } from './deploy/deploy.ts';\nEOF\n"
      + "echo \"import './deploy/facts.ts'\" > x.mjs", "platform"),
     [".github/workflows/probe.yml imports platform/deploy/deploy.ts",
      ".github/workflows/probe.yml imports platform/deploy/facts.ts"]],
    ["a step whose shell is node, and a script of github-script", [
      "on: push", "jobs:", "  probe:", "    runs-on: ubuntu-latest", "    steps:",
      "      - shell: node {0}", "        run: |",
      "          import('./platform/deploy/deploy.ts');",
      "      - uses: actions/github-script@v7", "        with:", "          script: |",
      "            require('./platform/owner/src/owner-do.ts');"].join("\n"),
     [".github/workflows/probe.yml imports platform/deploy/deploy.ts",
      `.github/workflows/probe.yml imports ${OWNER_DO}`]],
    ["a path rooted at an expression or at the root, by -e and in a step's own text", [
      "on: push", "jobs:", "  probe:", "    runs-on: ubuntu-latest", "    steps:",
      "      - run: node -e \"import '${{ github.workspace }}/platform/deploy/deploy.ts'\"",
      "      - run: node -e \"import('$GITHUB_WORKSPACE/platform/deploy/facts.ts')\"",
      "      - shell: node {0}", "        run: |",
      "          require('${{ github.workspace }}/platform/owner/src/owner-do.ts');",
      "          await import('/home/runner/work/x/x/platform/deploy/cloudflare.ts');",
    ].join("\n"),
     [".github/workflows/probe.yml imports platform/deploy/deploy.ts",
      ".github/workflows/probe.yml imports platform/deploy/facts.ts",
      `.github/workflows/probe.yml imports ${OWNER_DO}`,
      ".github/workflows/probe.yml imports /home/runner/work/x/x/platform/deploy/cloudflare.ts",
     ].sort()],
  ])("sees, in a workflow, %s", (_what, text, expected) => {
    expect(found({}, { ".github/workflows/probe.yml": text }).sort()).toEqual(expected);
  });

  it("reads every composite action the repository holds, with its workflows", () => {
    expect(actionFiles().length).toBeGreaterThan(0);
    expect(actionFiles().filter((path) => !/^\.github\/actions\/[^/]+\/action\.ya?ml$/.test(path)))
      .toEqual([]);
    expect(readdirSync(join(REPO, ".github", "actions")).length).toBe(actionFiles().length);
    expect([...steps().keys()]).toEqual(expect.arrayContaining(actionFiles()));
    expect(steps().size).toBe(workflowNames().length + actionFiles().length);
  });

  it("allows a step the repository's scripts, and a shell command of an import's words", () => {
    expect(found({ "scripts/probes/probe/step.js": "" }, { ".github/workflows/probe.yml": [
      "on: push", "jobs:", "  probe:", "    runs-on: ubuntu-latest", "    steps:",
      "      - uses: actions/github-script@v7", "        with:", "          script: |",
      "            const root = process.env.GITHUB_WORKSPACE;",
      "            const { x } = require(`${root}/scripts/probes/probe/step.js`);",
      "      - run: |", "          node -e \"import('yaml')\"",
      "          security import \"$dir/distribution.p12\" -k \"$keychain\"",
    ].join("\n") })).toEqual([]);
  });

  it("sees, in a composite action, an inline import", () => {
    expect(found({}, { ".github/actions/probe/action.yml": [
      "runs:", "  using: composite", "  steps:", "    - shell: bash",
      "      run: node -e \"import './platform/deploy/deploy.ts'\""].join("\n") }))
      .toEqual([".github/actions/probe/action.yml imports platform/deploy/deploy.ts"]);
  });

  it.each([
    ["a Worker its own source and data, the contract and the source records", {
      "platform/doors/src/probe.ts": [
        'import { a } from "./tools";', 'import { b } from "../../contract/src/text";',
        'import { c } from "../../sources/src/catalog";', 'import d from "../shared-apps.json";',
        'import e from "../../contract/identity.json";',
      ].join("\n") }],
    ["the owner the starter's package, and the sandbox Worker the runner's wire", {
      "platform/owner/src/probe.ts": 'import s from "../../starter/starter.json";',
      "platform/sandbox/src/probe.ts": 'import type { StartDoc } from "../runner/protocol";' }],
    ["each Worker a package it bundles", {
      "platform/gateway/src/probe.ts": 'import { getModels } from "@earendil-works/pi-ai/models";',
      "platform/owner/src/probe.ts": 'import { x } from "agents/lifecycle";' }],
    ["the probes the route probe, the runner its own modules, the template both", {
      "platform/sandbox/runner/probes.ts": 'import { reply } from "./route";',
      "platform/sandbox/runner/probe.ts": 'import { LOADER } from "./protocol";',
      "platform/sandbox/runner/core/probe.ts":
        'import type { StartDoc } from "../protocol";\nimport { remove } from "./fsafe";\n' +
        'import { createHash } from "node:crypto";',
      "platform/sandbox/template/probe.ts": 'import type { Plan } from "../runner/probes";' }],
    ["the deploy kit the pair and its paths, and its tests the same", {
      "platform/deploy/probe.ts":
        'import { pairTag } from "../sandbox/template/pair";\nimport { REPO } from "../ci/paths";',
      "platform/deploy/guards/probe.test.ts":
        'import { pairTag } from "../../sandbox/template/pair";\nimport "../../ci/workers";' }],
    ["the importer the contract, the deploy kit's Cloudflare module and the starter's package", {
      "platform/import/probe.ts": [
        'import { x } from "../contract/src/content";',
        'import { cf } from "../deploy/cloudflare";',
        'import { carried } from "../owner/src/starter-package";',
      ].join("\n"),
      "platform/import/guards/probe.test.ts":
        'import { f } from "../../deploy/facts";' }],
    ["the owner app its own pages, by the path they are served at", {
      "platform/doors/app/probe.js": 'import { h } from "/app/static/view.js";' }],
    ["a test its own workspace, the contract, the records and the ci kit", {
      "platform/owner/test/probe.test.ts": [
        'import { x } from "../src/ledger";', 'import { y } from "../../contract/src/text";',
        'import { DARK } from "../../ci/fixtures";', 'import { c } from "../../sources/src/catalog";',
        'import { z } from "@tinyassets/contract/src/ids";',
      ].join("\n") }],
    ["a guard the same, and a computed module", {
      "platform/owner/guards/probe.test.ts": [
        'import { x } from "../src/ledger";', 'import { PLATFORM } from "../../ci/paths";',
        "export const f = (n: string) => import(n);",
      ].join("\n"),
      "platform/ci/guards/probe.test.ts":
        'import { REPO } from "../paths";\nexport const f = (n: string) => import(n);' }],
  ])("allows %s", (_what, files) => {
    expect(found(files)).toEqual([]);
  });

  it("allows a workflow's inline module a package, and a step a script in a layer", () => {
    expect(found({}, { ".github/workflows/probe.yml": workflow(
      "node --input-type=module -e \"import { parse } from 'yaml';\"\n"
      + "node --import ./sandbox/template/resolve.mjs sandbox/template/checks.ts", "platform") }))
      .toEqual([]);
  });

  // Each case's table is its own, and the files here hold every landing their imports make, so
  // they use all of the table but what the case leaves unused.
  const imported = new Map([
    ["platform/doors/src/a.ts", 'import "node:fs";\nimport "../../contract/src/text";'],
    ["platform/gateway/src/a.ts", 'import "@earendil-works/pi-ai/models";'],
    ["platform/contract/src/text.ts", "export {};"]]);
  it.each<[string, Pick<Layer, "may" | "packages" | "also">, string[]]>([
    ["nothing, where each name is used", {
      packages: ["node:fs"], may: ["platform/contract/src/*.ts", "!platform/contract/src/ids.ts"],
      also: { gateway: { packages: ["@earendil-works/pi-ai"] } } }, []],
    ["a package no file of its layer imports", { packages: ["node:fs", "node:os"], may: [] },
     ["probe lists node:os, which none of its files imports"]],
    ["each alternative of its own path, which none of its files imports", {
      packages: ["node:fs"], may: ["platform/contract/src/{text,ids}.ts"] },
     ["probe may import platform/contract/src/ids.ts, which none of its files imports"]],
    ["its own path written out alone, though a shared list holds the same", {
      packages: ["node:fs"], may: ["platform/contract/src/*.ts", "platform/ci/**"] },
     ["probe may import platform/ci/**, which none of its files imports"]],
    ["a Worker's package none of its own files imports", { packages: [], may: [],
      also: { gateway: { packages: ["@earendil-works/pi-ai", "node:fs"] } } },
     ["probe lists node:fs for gateway, which none of its files imports"]],
    ["a key of also that is no Worker", { packages: ["node:fs"], may: [],
      also: { nowhere: { packages: ["node:fs"] } } },
     ["probe names nowhere in also, which is no Worker"]],
    ["each alternative of a Worker's path, which none of its files imports", {
      packages: ["node:fs"], may: [],
      also: { doors: { may: ["platform/contract/src/{text,ids}.ts"] } } },
     ["probe lets doors import platform/contract/src/ids.ts, which none of its files imports"]],
    ["a Worker's package its layer allows already", {
      packages: ["node:fs", "@earendil-works/pi-ai"], may: [],
      also: { gateway: { packages: ["@earendil-works/pi-ai"] } } },
     ["probe lists @earendil-works/pi-ai for gateway, which its layer allows already"]],
    ["a Worker's path its layer allows already", {
      packages: ["node:fs"], may: ["platform/contract/src/*.ts"],
      also: { doors: { may: ["platform/contract/src/text.ts"] } } },
     ["probe lets doors import platform/contract/src/text.ts, which its layer allows already"]],
  ])("sees an allowance unused: %s", (_what, table, expected) => {
    const layers: Layer[] = [{ name: "probe", files: ["platform/<worker>/src/**"], ...table }];
    const inline: Layer = { name: "inline", files: [], may: [], packages: [] };
    expect(layerProblems({ files: imported, layers, inline, workers: WORKERS }).unused)
      .toEqual(expected);
  });

  it("sees an allowance unused: a path only a test that inherits it lands on", () => {
    const layers: Layer[] = [
      { name: "source", files: ["platform/<ws>/src/**"], may: ["platform/contract/src/text.ts"],
        packages: [] },
      { name: "tests", files: ["platform/<ws>/test/**"], may: [], inherits: true,
        packages: [] }];
    const inline: Layer = { name: "inline", files: [], may: [], packages: [] };
    const files = new Map([["platform/doors/src/a.ts", "export {};"],
                           ["platform/doors/test/a.test.ts", 'import "../../contract/src/text";'],
                           ["platform/contract/src/text.ts", "export {};"]]);
    const { unused, violations } = layerProblems({ files, layers, inline, workers: WORKERS });
    expect([unused, violations]).toEqual([
      ["source may import platform/contract/src/text.ts, which none of its files imports"], []]);
  });

  it("checks the names taken of a limited module wherever its import lands it: a folder's " +
     "index by `.` or `../`, never the file beside it, and by its workspace's package", () => {
    const layers: Layer[] = [{
      name: "probe", files: ["platform/doors/**"], packages: [],
      may: ["platform/doors/**", "platform/sandbox/runner/protocol.ts"],
      names: { "platform/doors/x/index.ts": ["A"],
               "platform/sandbox/runner/protocol.ts": ["COMMAND"] },
    }];
    const files = new Map([
      ["platform/doors/x.ts", "export const A = 1, B = 2;"],
      ["platform/doors/x/index.ts", "export const A = 1, B = 2;"],
      ["platform/doors/x/a.ts", 'import { A, B } from ".";'],
      ["platform/doors/x/c/d.ts", 'export { A, B } from "../";'],
      ["platform/doors/b.ts",
       'import { COMMAND, EXIT } from "@tinyassets/sandbox/runner/protocol.ts";']]);
    expect(layerProblems({ files, layers, workers: WORKERS }).violations
      .map((each) => each.what)).toEqual([
      "platform/doors/x/a.ts imports B from platform/doors/x/index.ts",
      "platform/doors/x/c/d.ts imports B from platform/doors/x/index.ts",
      "platform/doors/b.ts imports EXIT from platform/sandbox/runner/protocol.ts"]);
  });

  it("sees a file two layers hold, and the last pattern decides", () => {
    const layers: Layer[] = [{ name: "a", files: ["platform/doors/**", "!platform/doors/x/**",
                                                  "platform/doors/x/y.ts"], may: [], packages: [] },
                             { name: "b", files: ["platform/doors/x/**"], may: [], packages: [] }];
    expect(layersOf("platform/doors/x/y.ts", layers, WORKERS).map((each) => each.name))
      .toEqual(["a", "b"]);
    expect(layersOf("platform/doors/x/z.ts", layers, WORKERS).map((each) => each.name))
      .toEqual(["b"]);
    expect(layerProblems({ files: new Map([["platform/doors/x/y.ts", "export {};"]]), layers,
                           workers: WORKERS }).unplaced)
      .toEqual(["platform/doors/x/y.ts is in 2 layers: a, b"]);
  });
});

describe("the owed ratchet", () => {
  const owes = (what: string, fix = "B1"): Owed => ({ guard: "layers", what, fix });
  const held = [{ workspace: "doors", what: "a imports b" }];
  const unowed = "a imports b: owed by no one (fix it; platform/doors/guards/rules.ts's OWED " +
                 "lists only what the fix it names will remove)";

  it("passes a violation its workspace owes, by the guard that finds it", () => {
    expect(ratchet("layers", held, new Map([["doors", [owes("a imports b")]],
                                            ["owner", [{ ...owes("x"), guard: "other" }]]])))
      .toEqual([]);
  });

  it.each([
    ["a violation no one owes", new Map<string, Owed[]>(), [unowed]],
    ["one only another workspace owes", new Map([["owner", [owes("a imports b")]]]), [
      'platform/owner/guards/rules.ts owes "a imports b", which no longer holds: delete the entry',
      unowed]],
    ["an owed one that no longer holds", new Map([["doors", [owes("a imports b"), owes("c")]]]),
     ['platform/doors/guards/rules.ts owes "c", which no longer holds: delete the entry']],
    ["one owed twice", new Map([["doors", [owes("a imports b"), owes("a imports b")]]]),
     ['platform/doors/guards/rules.ts owes "a imports b" twice']],
    ["one owed with no fix named", new Map([["doors", [owes("a imports b", "later")]]]),
     ['platform/doors/guards/rules.ts owes "a imports b" with no fix named ("later")']],
  ])("fails %s", (_what, owed, expected) => {
    expect(ratchet("layers", held, owed)).toEqual(expected);
  });

  it("sees an entry owed to a guard no one holds", () => {
    expect(unheld(new Map([["owner", [{ ...owes("x"), guard: "layer" }, owes("y")]]])))
      .toEqual(['platform/owner/guards/rules.ts owes "x" to "layer", a guard no one holds']);
  });
});

describe("the banned names' closure", () => {
  it("walks a module outside every Worker's source, read from disk, on the way", () => {
    const sources = new Map([
      ["doors/src/probe.ts", 'export type { Refusal } from "../../ci/guards/fixtures/helper";'],
      ["contract/src/refusal.ts", "export class Refusal {}"]]);
    expect([...closure("doors", sources).keys()]).toEqual(["doors/src/probe.ts",
      "ci/guards/fixtures/helper.ts", "contract/src/refusal.ts"]);
  });
});

describe("the loads the exits, model-calls and release guards and the dry run read", () => {
  const has = (keys: readonly string[]) => (path: string) => keys.includes(path);

  it("land each path, a workspace's package's too, by the caller's files, in its keys", () => {
    const text = ['import "./probe-x";', 'import ".";', 'import "@tinyassets/ci/probe-x";',
                  'import "@tinyassets/contract/src/ids.ts";', 'import "vitest";',
                  "await import(name);"].join("\n");
    expect(loadsOf("platform/ci/a.ts", text, has(["platform/ci/probe-x.ts", "platform/ci.ts",
                                                  "platform/ci/index.ts",
                                                  "platform/contract/src/ids.ts"]), "", "runs"))
      .toEqual({ paths: ["platform/ci/probe-x.ts", "platform/ci/index.ts",
                         "platform/ci/probe-x.ts", "platform/contract/src/ids.ts"],
                 packages: ["vitest", "<computed in platform/ci/a.ts>"] });
    expect(loadsOf("ci/a.ts", text, has(["ci/probe-x.ts", "ci/index.ts", "contract/src/ids.ts"]),
                   "platform", "runs"))
      .toEqual({ paths: ["ci/probe-x.ts", "ci/index.ts", "ci/probe-x.ts", "contract/src/ids.ts"],
                 packages: ["vitest", "<computed in ci/a.ts>"] });
  });

  it("land a folder on its package.json's main: by its workspace's package, and by `..`", () => {
    const main = ["platform/desktop/app/main.ts"];
    expect(loadsOf("platform/ci/a.ts", 'import "@tinyassets/desktop";', has(main), "", "runs")
      .paths)
      .toEqual(main);
    expect(loadsOf("platform/desktop/app/x.ts", 'import "..";', has(main), "", "runs").paths)
      .toEqual(main);
  });

  // The sandbox's runner, as its build writes it, spelled so no reader of a build's output
  // takes this file for one (the sandbox's "the bundles' names" guard).
  const output = `${["..", "dist", "runner"].join("/")}.mjs`;
  const app = (...names: string[]) => names.map((name) => `desktop/app/${name}`);
  // Each spelling of a path load: from, specifier, the files the caller holds (from
  // `platform/`), and where it lands, or null where it lands on no file.
  const spellings: readonly (readonly [string, string, string, string[], string | null])[] = [
    ["a named file beside its declaration", "desktop/app/a.ts", "./x.wasm",
     app("x.wasm", "x.wasm.d.ts"), "desktop/app/x.wasm"],
    ["a named file by its package", "desktop/app/a.ts", "@tinyassets/desktop/app/n.txt",
     app("n.txt", "n.txt.d.ts"), "desktop/app/n.txt"],
    ["`.mjs` beside `.d.mts`", "desktop/app/a.ts", "./x.mjs", app("x.mjs", "x.d.mts"),
     "desktop/app/x.mjs"],
    ["`.mjs` beside `.d.mts`, by its package", "desktop/app/a.ts",
     "@tinyassets/desktop/app/x.mjs", app("x.mjs", "x.d.mts"), "desktop/app/x.mjs"],
    ["`.cjs` beside `.d.cts`", "desktop/app/a.ts", "./x.cjs", app("x.cjs", "x.d.cts"),
     "desktop/app/x.cjs"],
    ["`.js` beside `.d.ts`", "desktop/app/a.ts", "./x.js", app("x.js", "x.d.ts"),
     "desktop/app/x.js"],
    ["extensionless, `.js` beside `.d.ts`", "desktop/app/a.ts", "./x", app("x.js", "x.d.ts"),
     "desktop/app/x.js"],
    ["extensionless, by its package", "desktop/app/a.ts", "@tinyassets/desktop/app/x",
     app("x.js", "x.d.ts"), "desktop/app/x.js"],
    ["a folder, `index.js` beside `index.d.ts`", "desktop/app/a.ts", "./f",
     app("f/index.js", "f/index.d.ts"), "desktop/app/f/index.js"],
    ["a folder by a trailing slash", "desktop/app/a.ts", "./f/",
     app("f/index.js", "f/index.d.ts"), "desktop/app/f/index.js"],
    ["a `.js` written for `.ts`", "desktop/app/a.ts", "./y.js", app("y.ts"), "desktop/app/y.ts"],
    ["a dotted name of a script", "desktop/app/a.ts", "./x.config", app("x.config.ts"),
     "desktop/app/x.config.ts"],
    ["a package's main", "ci/a.ts", "@tinyassets/desktop", app("main.ts"), "desktop/app/main.ts"],
    ["a package's main, a file beside its folder", "ci/a.ts", "@tinyassets/desktop",
     [...app("main.ts"), "desktop.ts"], "desktop/app/main.ts"],
    ["a value load beside a lone declaration", "desktop/app/a.ts", "./t", app("t.d.ts"), null],
    ["`.mjs` named, beside a lone `.d.mts`", "desktop/app/a.ts", "./gen.mjs", app("gen.d.mts"),
     null],
    ["a query (`?module`)", "desktop/app/a.ts", "./x.wasm?module", app("x.wasm"), null],
    ["a Worker's build output, unbuilt", "sandbox/src/a.ts", output, [],
     `sandbox/${output.slice("../".length)}`],
    ["a trailing slash after a file", "desktop/app/a.ts", "./x.ts/", app("x.ts"), null],
    ["a path out of the repository", "ci/a.ts", "../../../scripts/x.ts", ["../scripts/x.ts"],
     null],
    ["a path out of the repository, by a package", "ci/a.ts",
     "@tinyassets/ci/../../../scripts/x.ts", ["../scripts/x.ts"], null],
    ["a named file the caller does not hold", "desktop/app/a.ts", "./x.wasm", [], null],
  ];

  it.each(spellings)("land a path load on the file a run loads, by the runtime's rule alone, " +
                     "in each root's keys: %s", (_what, from, specifier, held, lands) => {
    const repo = (path: string) => posix.join("platform", path);
    expect(pathOf(from, specifier, has(held), "platform")).toBe(lands ?? undefined);
    expect(pathOf(repo(from), specifier, has(held.map(repo)), ""))
      .toBe(lands === null ? undefined : repo(lands));
  });

  it("refuse a load that lands on no file the caller holds", () => {
    expect(() => loadsOf("platform/ci/a.ts", 'import "./nope";\nimport "@tinyassets/ci/b";',
                         has([]), "", "runs"))
      .toThrow("platform/ci/a.ts loads ./nope, which lands on no file; platform/ci/a.ts loads " +
               "@tinyassets/ci/b, which lands on no file");
  });

  it("name each workspace by its package, and refuse one whose `exports` remaps its name", () => {
    expect(packageNames(new Map([["owner", { name: "@tinyassets/owner" }], ["docs", {}]])))
      .toEqual(new Map([["@tinyassets/owner", "platform/owner"]]));
    expect(() => packageNames(new Map([["desktop", { name: "@tinyassets/desktop",
                                                     exports: "./app/main.ts" }]])))
      .toThrow("platform/desktop/package.json has exports, which the kit's landing");
  });

  it("take a folder's entry from its `main` alone, never its types, and refuse an entry a " +
     "bundler reads first (`module`, `browser`, `exports`)", () => {
    const main = { main: "lib/run.js", types: "index.d.ts", typings: "x.d.ts",
                   typesVersions: { "*": { "*": ["y.d.ts"] } } };
    expect(mainOf("f/package.json", main)).toBe("lib/run.js");
    expect(mainOf("f/package.json", { types: "index.d.ts" })).toBeUndefined();
    for (const field of ["module", "browser", "exports"]) {
      expect(() => mainOf("f/package.json", { main: "lib/run.js", [field]: "x.js" }))
        .toThrow(`f/package.json has ${field}, which the kit's landing`);
    }
    // The design system's manifest names `module` and `exports` beside `main`: a folder load
    // of it fails loudly.
    expect(() => pathOf("WebSite/x.ts", "./design-system", () => false, ""))
      .toThrow("WebSite/design-system/package.json has exports");
  });

  it("leave a load of types alone out of what a run loads, keep it and a script's " +
     "declaration in what the compiler follows, and refuse a value load of a lone declaration",
     () => {
    const text = ['/// <reference path="./w.d.ts" />', 'import type { T } from "./t.d.ts";',
                  'export type { U } from "./u";', 'type V = import("./v").V;',
                  'import type W = require("./w2");'].join("\n");
    const held = has(app("t.d.ts", "u.ts", "v.ts", "w2.ts", "w.d.ts", "c.js", "c.d.ts",
                         "m.mjs", "m.d.mts"));
    expect(loadsOf("desktop/app/a.ts", text, held, "platform", "runs"))
      .toEqual({ paths: [], packages: [] });
    expect(loadsOf("desktop/app/a.ts", text, held, "platform", "compiles").paths.sort())
      .toEqual(app("t.d.ts", "u.ts", "v.ts", "w.d.ts", "w2.ts"));
    expect(() => loadsOf("desktop/app/a.ts", 'import "./t";', held, "platform", "runs"))
      .toThrow("desktop/app/a.ts loads ./t, which lands on no file");
    // A script with its declaration beside it: a run loads the script, the compiler reads both.
    const scripts = 'import type { C } from "./c";\nimport "./m.mjs";';
    expect(loadsOf("desktop/app/a.ts", scripts, held, "platform", "runs").paths)
      .toEqual(app("m.mjs"));
    expect(loadsOf("desktop/app/a.ts", scripts, held, "platform", "compiles").paths)
      .toEqual(app("c.js", "c.d.ts", "m.mjs", "m.d.mts"));
  });

  it("read the repository's loads as the dry run asks them: what compiles, a Python module's " +
     "by its names, none of a file not tracked", () => {
    const files = new Map([["platform/a.ts", 'import type { T } from "./t";\nimport "./c.js";'],
                           ["platform/t.ts", ""], ["platform/c.js", ""], ["platform/c.d.ts", ""],
                           ["scripts/a.py", "import b"], ["scripts/b.py", ""],
                           ["platform/gone.ts", 'import "./t";']]);
    const loads = treeLoads(files, (path) => files.has(path) && path !== "platform/gone.ts");
    expect(loads("platform/a.ts")).toEqual(["platform/t.ts", "platform/c.js", "platform/c.d.ts"]);
    expect(loads("scripts/a.py")).toEqual(["scripts/b.py"]);
    expect(loads("platform/gone.ts")).toEqual([]);
  });

  it("refuse, in a Worker's closure, a load by its workspace's package that lands on no file",
     () => {
    expect(() => closure("gateway", new Map([
      ["gateway/src/probe.ts", "import { y } from '@tinyassets/contract/src/nope';"]])))
      .toThrow("gateway/src/probe.ts loads @tinyassets/contract/src/nope, which lands on no file");
  });

  it("land, in a Worker's closure, a data file in a workspace's `src/` by its package", () => {
    expect([...closure("gateway", new Map([["gateway/src/probe.ts",
      "import r from '@tinyassets/sources/src/model-ranking.json' with { type: 'json' };"]]))
      .keys()]).toEqual(["gateway/src/probe.ts"]);
  });
});
