/**
 * Every module the desktop's own scripts load resolves in Node as it is written: the build, the
 * packaged app's checks, the window's fixtures (in Electron) and the release's tools are `.mjs`
 * and `.cjs` files Node runs with no bundler, which resolves a relative specifier only as
 * written. A sibling imported without its `.ts` is found by a bundler, by vitest and by tsc,
 * never by Node: the Mac app job's `packaged.mjs` met `core/layout.ts`'s `./fsafe` so
 * (`docs/decisions/untangle-2026-11/engine-install-one.md`). So each script's graph is walked,
 * by every import Node runs (`from`, `export … from`, `import()`, `require()`; never a
 * type-only one), and each relative specifier must name a file. It is read, not run: the window's modules import
 * Electron, which only Electron loads.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { PLATFORM } from "../../ci/paths";

const DESKTOP = join(PLATFORM, "desktop");

/** Every `.mjs` or `.cjs` script of the desktop's own, never a build's output. */
function scripts(dir = DESKTOP): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["out", "node_modules", "dist"].includes(entry.name) ? [] : scripts(path);
    }
    return /\.[mc]js$/.test(entry.name) ? [path] : [];
  });
}

/** The relative specifiers `source` (at `path`) has Node load: never a type-only import. */
function loaded(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true,
                                   path.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
        && node.importClause?.isTypeOnly !== true) {
      found.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined
               && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
               && node.arguments[0] !== undefined && ts.isStringLiteral(node.arguments[0])) {
      found.push(node.arguments[0].text);
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
               && node.expression.text === "require" && node.arguments[0] !== undefined
               && ts.isStringLiteral(node.arguments[0])) {
      found.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found.filter((specifier) => specifier.startsWith("./") || specifier.startsWith("../"));
}

/** Each relative specifier under the scripts' graphs that names no file, and where. */
function unresolved(entries: readonly string[]): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];
  const queue = [...entries];
  for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
    if (seen.has(path)) {
      continue;
    }
    seen.add(path);
    for (const specifier of loaded(path, readFileSync(path, "utf8"))) {
      const target = resolve(dirname(path), specifier);
      if (!existsSync(target) || !statSync(target).isFile()) {
        missing.push(`${relative(PLATFORM, path)} imports ${specifier}`);
      } else if (/\.(?:ts|mjs|cjs|js)$/.test(target)) {
        queue.push(target);
      }
    }
  }
  return missing;
}

describe("the desktop's scripts in Node", () => {
  it("load only modules each named as written, down their whole graph", () => {
    const entries = scripts();
    expect(entries.some((path) => path.endsWith("window-fixture.cjs"))).toBe(true);
    expect(unresolved(entries)).toEqual([]);
  });

  it("see each import Node runs, and no type-only one", () => {
    const source = ['import { a } from "./a.ts";', 'import type { B } from "./b";',
                    'export { c } from "./c.ts";', 'export type { D } from "./d";',
                    'const e = await import("../e.ts");', 'import f from "node:fs";',
                    'import "./g";'].join("\n");
    expect(loaded("x.ts", source)).toEqual(["./a.ts", "./c.ts", "../e.ts", "./g"]);
    expect(loaded("x.cjs", 'module.exports = async () => (await import("./h"));'))
      .toEqual(["./h"]);
    expect(loaded("x.cjs", 'const i = require("../i"); const j = require("node:fs");'))
      .toEqual(["../i"]);
  });
});
