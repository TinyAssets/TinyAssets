/**
 * A workspace whose `package.json` says `"sideEffects": false` tells every bundler (esbuild,
 * wrangler's) that a module of it nothing reads may be left out, so its `src/` does nothing on
 * import: each top-level statement is an import, an export or a declaration. The contract's
 * and the sources' say so, so the image's install takes in only what it reads of them
 * (`docs/decisions/untangle-2026-11/image-limits-link.md`). A declaration's initializer is
 * not read here; the module-state guard holds it keeps no state.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { PLATFORM } from "../paths";
import { parse, reporter, sourcesOf, workerSources } from "../kit/sources";

/** Each statement of `sources` (by path) that does something on import. */
function effects(sources: ReadonlyMap<string, string>): string[] {
  const problems: string[] = [];
  for (const [path, source] of sources) {
    const file = parse(path, source);
    const report = reporter(file, problems);
    for (const statement of file.statements) {
      if (!(ts.isImportDeclaration(statement) || ts.isImportEqualsDeclaration(statement)
            || ts.isExportDeclaration(statement) || ts.isExportAssignment(statement)
            || ts.isVariableStatement(statement) || ts.isFunctionDeclaration(statement)
            || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement)
            || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)
            || ts.isModuleDeclaration(statement))) {
        report(statement, "a statement run on import, in a package free of side effects");
      }
    }
  }
  return problems;
}

/** Each workspace that declares its modules free of side effects. */
function sideEffectFree(): string[] {
  const { workspaces } = JSON.parse(readFileSync(join(PLATFORM, "package.json"), "utf8")) as
    { workspaces: string[] };
  return workspaces.filter((workspace) => (JSON.parse(readFileSync(
    join(PLATFORM, workspace, "package.json"), "utf8")) as { sideEffects?: unknown })
    .sideEffects === false);
}

describe("a workspace free of side effects", () => {
  it("runs nothing on import in its src/", () => {
    const free = sideEffectFree();
    expect(free).toEqual(expect.arrayContaining(["contract", "sources"]));
    const all = workerSources();
    expect(free.flatMap((workspace) => effects(sourcesOf(workspace, all)))).toEqual([]);
  });

  it("finds a statement run on import, and passes declarations, imports and exports", () => {
    expect(effects(new Map([["w/src/a.ts", [
      'import { b } from "./b";', "export { b };", "export const A = 4 * 1024;",
      "function f() {}", "class C {}", "interface I {}", "type T = I;",
      "globalThis.x = 1;", "if (A) { f(); }", "f();",
    ].join("\n")]]))).toEqual([
      "w/src/a.ts:8: a statement run on import, in a package free of side effects",
      "w/src/a.ts:9: a statement run on import, in a package free of side effects",
      "w/src/a.ts:10: a statement run on import, in a package free of side effects",
    ]);
  });
});
