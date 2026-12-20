/**
 * The exits guard (`runner-exit-drained.md`): our commands end by `exitDrained`
 * (`sandbox/runner/core/exit.ts`), once what they wrote to stdout and stderr is written, never
 * by `process.exit` at once, which drops what a pipe or a socket has not yet taken.
 *
 * - **The sources**: every module the compiler reads (`KINDS`) under `GUARDED`, tests aside
 *   (a `test/` folder, a `*.test.*` file, the deploy kit's `guards/`): the sandbox's runner, its
 *   probes and hook program, the template's tools, the pause probe, the device's runner and the
 *   deploy kit.
 * - **An exit** is any read of `exit` off `process` (`process.exit`, `process["exit"]`,
 *   `globalThis.process.exit`), wherever it sits: called, or handed on as a value
 *   (`.then(process.exit)`, `.bind`, `.call`), which ends the process the same way; or `exit`
 *   taken of `node:process` by an import or of `process` by a destructuring. Not found:
 *   `process.reallyExit`,
 *   `process.abort`, a signal to the process's own pid, and `process` reached under another
 *   name, which no source does.
 * - **The table** (`EXITS`) allows each file's count, with its reason; a file with more or
 *   fewer, or an entry that no longer holds, fails (`siteProblems`).
 */
import { extname } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { type Hit, type Site, siteProblems } from "../kit/sites";
import { KINDS, parse, treeFiles } from "../kit/sources";

/** The folders and files read, from `platform/`. */
const GUARDED: readonly string[] = Object.freeze([
  "sandbox/runner", "sandbox/template", "sandbox/pause-probe.ts", "desktop/runner", "deploy"]);

/** What is not a source: a test, a test's folder, the deploy kit's guards. */
const NOT_SOURCE = /(?:^|\/)test\/|\.test\.[cm]?[jt]sx?$|^deploy\/guards\//;

const EXITS: readonly Site[] = Object.freeze([
  { file: "sandbox/runner/core/exit.ts", count: 1,
    reason: "`exitDrained`'s own, once both stdout's and stderr's writes are done" },
  // The device's runner: its own process, which answers no reader on stdout.
  { file: "desktop/runner/helped.ts", count: 3,
    reason: "the runner under the helper: its refusal to start with its pipe held across exec " +
            "and its failed start, each one line to the helper's log, and `exitHalted`, at " +
            "once by design: the helper gone, a drain could wait on a pipe no one reads" },
  { file: "desktop/runner/main.ts", count: 1,
    reason: "the app's runner, Electron's utility process, at a failed start: one line to the " +
            "app's log" },
  { file: "desktop/runner/stop.ts", count: 2,
    reason: "the end at the host's stop or a SIGTERM, its runs ended first, and its failure: " +
            "no answer on stdout" },
]);

/** Our sources under `GUARDED`, by path from `platform/`. */
function sources(): ReadonlyMap<string, string> {
  return new Map([...treeFiles(GUARDED.map((each) => `platform/${each}`))]
    .map(([path, text]) => [path.slice("platform/".length), text] as const)
    .filter(([path]) => extname(path) in KINDS && !NOT_SOURCE.test(path)));
}

/** Whether `node` is `process` or a member read named so (`globalThis.process`). */
const isProcess = (node: ts.Expression): boolean =>
  (ts.isIdentifier(node) && node.text === "process")
  || (ts.isPropertyAccessExpression(node) && node.name.text === "process");

/** Whether `node` reads `exit` of `process`, as a member or by a key. */
function readsExit(node: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === "exit" && isProcess(node.expression);
  }
  return ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
    && node.argumentExpression.text === "exit" && isProcess(node.expression);
}

/** Each exit in `files`, by its file, line and text. */
function exits(files: ReadonlyMap<string, string>): Hit[] {
  const hits: Hit[] = [];
  for (const [file, text] of files) {
    const source = parse(file, text);
    const hit = (node: ts.Node) => hits.push({
      file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      what: node.getText(source).replace(/\s+/g, " ") });
    const visit = (node: ts.Node): void => {
      if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
          && readsExit(node)) {
        // Called, the call is the hit, its arguments shown; else the read handed on.
        hit(ts.isCallExpression(node.parent) && node.parent.expression === node
          ? node.parent : node);
      } else if (ts.isImportSpecifier(node)
                 && (node.propertyName ?? node.name).text === "exit"
                 && ts.isStringLiteral(node.parent.parent.parent.moduleSpecifier)
                 && /^(?:node:)?process$/.test(node.parent.parent.parent.moduleSpecifier.text)) {
        hit(node);
      } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)
                 && ((node.propertyName ?? node.name) as ts.Identifier).text === "exit"
                 && ts.isVariableDeclaration(node.parent.parent)
                 && node.parent.parent.initializer !== undefined
                 && isProcess(node.parent.parent.initializer)) {
        hit(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return hits;
}

describe("the exits guard", () => {
  it("finds an exit no table allows only where `EXITS` allows it", () => {
    expect(siteProblems(exits(sources()), EXITS, "EXITS", "exits")).toEqual([]);
  });

  it("finds an exit by each way it is spelled, and nothing else", () => {
    const files = new Map([["sandbox/runner/spelled.ts", [
      'import { exit, argv } from "node:process";',
      'import { exit as quit } from "process";',
      "const { exit: leave } = process;",
      "process.exit(1);",
      'process["exit"](2);',
      "globalThis.process.exit(3);",
      "main(argv).then(process.exit);",
      "[1].forEach(process.exit);",
      "process.exit.bind(process)(4);",
      "process.exit.call(process, 5);",
      "process.exitCode = 6;",
      "other.exit(7);",
      'import { exit as unrelated } from "./exit";', ""].join("\n")]]);
    expect(exits(files).map((each) => `${each.line}: ${each.what}`)).toEqual([
      "1: exit", "2: exit as quit", "3: exit: leave", "4: process.exit(1)",
      '5: process["exit"](2)', "6: globalThis.process.exit(3)", "7: process.exit",
      "8: process.exit", "9: process.exit", "10: process.exit"]);
  });
});
