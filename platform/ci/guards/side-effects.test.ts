/**
 * A workspace's `package.json` `sideEffects` tells every bundler (esbuild, wrangler's) which of
 * its modules may be left out when nothing reads them. The contract's and the sources' name
 * every file of theirs but `src/` as having effects (their tests, their guards, a CLI, a fake
 * server), so the claim is `src/`'s alone, and the image's install takes in only what it reads
 * of them (`docs/decisions/untangle-2026-11/image-limits-link.md`). That `src/` does nothing
 * on import rests on two rules. Its statements are the module-state rule's
 * (`ci/kit/module-state.ts`, held over every `src/` by `module-state.test.ts`, with no
 * exemption for a flagged workspace): it reads every part of each, by tables that name every
 * kind TypeScript has, and refuses any that runs code at load. Its imports and exports-from
 * are this guard's: none is there for its effect alone (`forEffect`), since a bundler leaves
 * out such an import with the module that makes it.
 *
 * The flag's reach is read from esbuild itself: each script of a flagged workspace imported
 * for its effects alone, and esbuild names each import it leaves out for the flag.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, extname, join, posix } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { ruleLists } from "../kit/owed";
import { KINDS, parse, reporter, sourcesOf, treeFiles, workerSources } from "../kit/sources";
import { PLATFORM } from "../paths";

const esbuild = createRequire(join(PLATFORM, "package.json"))("esbuild") as
  typeof import("esbuild");

/** Each workspace whose `package.json` says which of its modules have side effects. */
function flagged(): string[] {
  const { workspaces } = JSON.parse(readFileSync(join(PLATFORM, "package.json"), "utf8")) as
    { workspaces: string[] };
  return workspaces.filter((workspace) => (JSON.parse(readFileSync(
    join(PLATFORM, workspace, "package.json"), "utf8")) as { sideEffects?: unknown })
    .sideEffects !== undefined);
}

/**
 * Of `scripts` (paths from `platform/`), those esbuild marks free of side effects: each
 * imported for its effects alone in one build, as a module that has one, so the flag alone
 * decides (a module of types alone would be left out unnamed).
 */
async function markedFree(scripts: readonly string[]): Promise<string[]> {
  const entry = scripts.map((path) => `import ${JSON.stringify(`./${path}`)};`).join("\n");
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: PLATFORM, sourcefile: "entry.mjs" },
    bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
    absWorkingDir: PLATFORM,
    plugins: [{
      name: "an-effect-each",
      setup(build) {
        build.onLoad({ filter: /.*/ }, () => ({ contents: "console.log(0);", loader: "js" }));
      },
    }],
  });
  return result.warnings.flatMap((warning) => {
    const path = /^Ignoring this import because "([^"]+)" was marked/.exec(warning.text)?.[1];
    return path === undefined ? [] : [path];
  }).sort();
}

/**
 * Each import or export-from of `sources` (by path from `platform/`) there for its effect
 * alone: one that binds nothing at run time (`import "x"`, `import {} from`, `export {} from`,
 * and one whose names are all types, which `verbatimModuleSyntax` keeps as `import {} from`),
 * or one that takes a module whole (`* as`, `export *`, its default by any name) from outside
 * the flagged `src/`s (`workspaces`), whose import may be what it is for. A module whole that
 * cannot have one is let be: a JSON module, or a Node built-in; so is one marked a type's,
 * erased whole.
 */
function forEffect(sources: ReadonlyMap<string, string>, workspaces: readonly string[]): string[] {
  const problems: string[] = [];
  for (const [path, source] of sources) {
    const file = parse(path, source);
    const report = reporter(file, problems);
    for (const statement of file.statements) {
      let whole: boolean;
      let named: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[];
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        if (clause?.isTypeOnly === true) {
          continue;
        }
        const bindings = clause?.namedBindings;
        whole = clause?.name !== undefined
          || (bindings !== undefined && ts.isNamespaceImport(bindings));
        named = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : [];
      } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined) {
        const clause = statement.exportClause;
        if (statement.isTypeOnly) {
          continue;
        }
        whole = clause === undefined || ts.isNamespaceExport(clause);
        named = clause !== undefined && ts.isNamedExports(clause) ? clause.elements : [];
      } else {
        continue;
      }
      const values = named.filter((each) => !each.isTypeOnly);
      // A module's default, by whatever name it is taken (`{ default as X }`, `"default"`,
      // `export { default } from`), is what `import X from` takes.
      whole ||= values.some((each) => (each.propertyName ?? each.name).text === "default");
      const binds = whole || values.length > 0;
      if (!ts.isStringLiteral(statement.moduleSpecifier!)) {
        report(statement, "an import of a module not named by a string");
        continue;
      }
      if (!binds) {
        report(statement, "an import for its effect alone");
        continue;
      }
      const from = statement.moduleSpecifier.text;
      const target = from.startsWith(".") ? posix.join(dirname(path), from) : from;
      const json = statement.attributes?.elements.some((each) =>
        each.name.getText(file) === "type" && ts.isStringLiteral(each.value)
        && each.value.text === "json") === true;
      if (whole && !json && !from.startsWith("node:")
          && !workspaces.some((workspace) => target.startsWith(`${workspace}/src/`))) {
        report(statement, `${from} taken whole, from outside a flagged src/`);
      }
    }
  }
  return problems;
}

describe("a workspace's side-effects flag", () => {
  it("marks free its src/ alone, which the module-state rule holds with no exemption",
     async () => {
    const workspaces = flagged();
    expect(workspaces).toEqual(expect.arrayContaining(["contract", "sources"]));
    const exempt = await ruleLists<unknown>("MODULE_STATE");
    expect(workspaces.filter((workspace) => exempt.has(workspace))).toEqual([]);
    const scripts = [...treeFiles(["platform"]).keys()]
      .map((path) => path.slice("platform/".length))
      .filter((path) => workspaces.some((workspace) => path.startsWith(`${workspace}/`))
                        && extname(path) in KINDS);
    expect(await markedFree(scripts))
      .toEqual(scripts.filter((path) => /^[^/]+\/src\//.test(path)).sort());
  });

  it("is held by a src/ that imports nothing for its effect alone", () => {
    const workspaces = flagged();
    const all = workerSources();
    expect(workspaces.flatMap((workspace) => forEffect(sourcesOf(workspace, all), workspaces)))
      .toEqual([]);
  });

  it("finds an import or export-from for its effect alone, and lets be one that binds what it " +
     "reads", () => {
    expect(forEffect(new Map([["w/src/a.ts", [
      'import { b } from "pkg";', 'import * as L from "./limits.ts";',
      'import raw from "../a.json" with { type: "json" };', 'import * as fs from "node:fs";',
      'import type * as T from "pkg";', 'import "./polyfill.ts";', 'import * as P from "pkg";',
      'import D from "../../other/src/d.ts";', 'import {} from "./b.ts";',
      'import { type T } from "pkg";', 'export {} from "pkg";', 'export { type U } from "./c.ts";',
      'export * from "pkg";', 'export * as Q from "pkg";', 'export * from "./limits.ts";',
      'export { c } from "pkg";', 'export type { V } from "pkg";', 'import type { W } from "pkg";',
      'import D2, { type X } from "./x.ts";', 'export * as R from "./limits.ts";',
      'import { default as X2 } from "pkg";', 'export { default } from "pkg";',
      'export { default as Q2 } from "pkg";', 'import { "default" as Y2 } from "pkg";',
      'import { a2, default as W2 } from "pkg";', 'export { "default" as Z2 } from "pkg";',
      'import { type default as T2 } from "pkg";', 'export { default } from "./limits.ts";',
      'import { default as L2 } from "../a.json" with { type: "json" };',
      'export * as default from "pkg";', 'import defer * as N2 from "pkg";',
    ].join("\n")]]), ["w"])).toEqual([
      "w/src/a.ts:6: an import for its effect alone",
      "w/src/a.ts:7: pkg taken whole, from outside a flagged src/",
      "w/src/a.ts:8: ../../other/src/d.ts taken whole, from outside a flagged src/",
      "w/src/a.ts:9: an import for its effect alone",
      "w/src/a.ts:10: an import for its effect alone",
      "w/src/a.ts:11: an import for its effect alone",
      "w/src/a.ts:12: an import for its effect alone",
      "w/src/a.ts:13: pkg taken whole, from outside a flagged src/",
      "w/src/a.ts:14: pkg taken whole, from outside a flagged src/",
      ...[21, 22, 23, 24, 25, 26].map((line) =>
        `w/src/a.ts:${line}: pkg taken whole, from outside a flagged src/`),
      "w/src/a.ts:27: an import for its effect alone",
      "w/src/a.ts:30: pkg taken whole, from outside a flagged src/",
      "w/src/a.ts:31: pkg taken whole, from outside a flagged src/",
    ]);
  });
});
