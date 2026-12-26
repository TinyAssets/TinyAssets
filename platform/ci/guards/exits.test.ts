/**
 * The exits guard (`runner-exit-drained.md`): our commands end by `exitDrained`
 * (`sandbox/runner/core/exit.ts`), once what they wrote to stdout and stderr is written, never
 * by `process.exit` at once, which drops what a pipe or a socket has not yet taken.
 *
 * - **The sources**: every module the compiler reads (`KINDS`) under `GUARDED`, tests aside
 *   (a `test/` folder, a `*.test.*` file, the deploy kit's and the ci kit's `guards/`): the
 *   sandbox's runner, its probes and hook program, the template's tools, the pause probe, the
 *   device's runner, the deploy kit, the ci kit and every workspace's memory legs
 *   (`ci-exit-drained.md`). Every module that ends by `exitDrained` is one of them.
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

import { loadsOf } from "../kit/imports";
import { DRAINED_EXIT } from "../kit/layers";
import { type Hit, type Site, siteProblems } from "../kit/sites";
import { KINDS, parse, treeFiles, treePaths } from "../kit/sources";

/** The folders and files read, from `platform/`, as git's pathspecs. */
const GUARDED: readonly string[] = Object.freeze([
  "sandbox/runner", "sandbox/template", "sandbox/pause-probe.ts", "desktop/runner", "deploy",
  "ci", "*/memory/*"]);

/** What is not a source: a test, a test's folder, the deploy kit's and the ci kit's guards. */
const NOT_SOURCE = /(?:^|\/)test\/|\.test\.[cm]?[jt]sx?$|^(?:deploy|ci)\/guards\//;

const EXITS: readonly Site[] = Object.freeze([
  { file: DRAINED_EXIT.slice("platform/".length), count: 1,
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
  // A memory leg's own workerd.
  { file: "ci/own-workerd.mjs", count: 3,
    reason: "at a signal, at once: a leg being stopped must not wait on a reader; and when " +
            "workerd exits early or cannot start, one line on stderr and exit 1 at once from " +
            "the child's handler, so none of the leg runs on against ports that may answer " +
            "for another process" },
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

/**
 * Each module of `all` (texts, from the repository root) that loads `exitDrained`, from
 * `platform/`, its loads landing on the files `files` lists (a binary one too).
 */
const drainers = (all: ReadonlyMap<string, string>, files: ReadonlySet<string>): string[] =>
  [...all].filter(([path, text]) => extname(path) in KINDS
                  && loadsOf(path, text, (each) => files.has(each), "", "runs").paths
                    .includes(DRAINED_EXIT))
    .map(([path]) => path.slice("platform/".length));

/** Of `drainers(all, files)`, each that `sources()` does not read and that is no test. */
function unread(all: ReadonlyMap<string, string>, files: ReadonlySet<string>): string[] {
  const read = sources();
  return drainers(all, files).filter((path) => !read.has(path) && !NOT_SOURCE.test(path));
}

describe("the exits guard", () => {
  it("finds an exit no table allows only where `EXITS` allows it", () => {
    expect(siteProblems(exits(sources()), EXITS, "EXITS", "exits")).toEqual([]);
  });

  it("reads every module that ends by `exitDrained`", () => {
    const all = treeFiles(["platform"]);
    const files = new Set(treePaths(["platform"]));
    expect(drainers(all, files).length).toBeGreaterThan(0);
    expect(unread(all, files)).toEqual([]);
  });

  it("sees a module that loads `exitDrained` by a path, its workspace's package's too, past " +
     "a load of a binary file, and not one that loads its types alone", () => {
    const owner = (name: string, from: string) =>
      [`platform/owner/src/${name}.ts`, `import { exitDrained } from "${from}";`] as const;
    const of = (all: ReadonlyMap<string, string>) => unread(all, new Set(all.keys()));
    expect(of(new Map([
      [DRAINED_EXIT, ""],
      owner("relative", "../../sandbox/runner/core/exit"),
      owner("named", "@tinyassets/sandbox/runner/core/exit.ts"),
      owner("named-bare", "@tinyassets/sandbox/runner/core/exit"),
      ["platform/owner/src/typed.ts",
       'import type { exitDrained } from "../../sandbox/runner/core/exit";']]))).toEqual([
      "owner/src/relative.ts", "owner/src/named.ts", "owner/src/named-bare.ts"]);
    expect(() => of(new Map([owner("elsewhere", "@tinyassets/sandbox/runner/core/exit-not")])))
      .toThrow("lands on no file");
    const [path, text] = owner("binary", "../../sandbox/runner/core/exit");
    expect(unread(new Map([[DRAINED_EXIT, ""], [path, `import "./icon.png";\n${text}`]]),
                  new Set([DRAINED_EXIT, path, "platform/owner/src/icon.png"])))
      .toEqual(["owner/src/binary.ts"]);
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
