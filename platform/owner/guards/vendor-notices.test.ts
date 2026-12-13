/**
 * The one way to a vendor's limit's notice (`untangle-2026-11/vendor-limit-move-2.md`
 * decision 2). The store refuses that type on every way but `Notices.limitNotice` (its
 * `general`, held by `test/notices.test.ts`), so no spelling of another call reaches it. This
 * guard holds the one way in: `limitNotice` is named only by the run host's
 * `noticeVendorLimit` (`launch.ts`), and that only by `Runs.#letGo`, which reads whether a
 * limit stands. A name counts wherever it is written, a reference, a property or a string, so
 * an alias, a `.call` or an element access is found as a call is.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { parse, reporter, workerSources } from "../../ci/kit/sources";

/**
 * Where each name may be written, as `within` names it: its definitions, the launcher's
 * needs' `notices` property, and its one caller.
 */
const ALLOWED: Readonly<Record<string, readonly { file: string; in: string }[]>> = {
  limitNotice: [{ file: "owner/src/notices.ts", in: "MethodDeclaration Notices.limitNotice" },
                { file: "owner/src/launch.ts", in: "PropertySignature LauncherNeeds.notices" },
                { file: "owner/src/launch.ts",
                  in: "MethodDeclaration Launcher.noticeVendorLimit" }],
  noticeVendorLimit: [{ file: "owner/src/runs.ts",
                        in: "MethodSignature RunHost.noticeVendorLimit" },
                      { file: "owner/src/launch.ts",
                        in: "MethodDeclaration Launcher.noticeVendorLimit" },
                      { file: "owner/src/runs.ts", in: "MethodDeclaration Runs.#letGo" }],
};

/** The members a name is placed in, each by its exact syntax kind. */
const MEMBERS = new Set([ts.SyntaxKind.MethodDeclaration, ts.SyntaxKind.MethodSignature,
                         ts.SyntaxKind.PropertySignature, ts.SyntaxKind.PropertyDeclaration]);

/**
 * The nearest member `node` is in, as its exact syntax kind, the class or interface it is of
 * and its name (`MethodDeclaration Runs.#letGo`, `PropertySignature LauncherNeeds.notices`),
 * so a method and a property of one name, an interface's property and a class's (a class
 * merged with an interface of its name), or two classes' members, never pass for each other.
 */
function within(node: ts.Node): string | undefined {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    const kind = MEMBERS.has(at.kind) ? ts.SyntaxKind[at.kind] : undefined;
    if (kind !== undefined) {
      const of = at.parent;
      const owner = (ts.isClassDeclaration(of) || ts.isInterfaceDeclaration(of))
        && of.name !== undefined ? of.name.text : "";
      return `${kind} ${owner}.${(at as ts.ClassElement).name!.getText()}`;
    }
  }
  return undefined;
}

/** Each place in `fileName` that writes one of the names where it may not be. */
function strays(fileName: string, source: string): string[] {
  const file = parse(fileName, source);
  const problems: string[] = [];
  const report = reporter(file, problems);
  const visit = (node: ts.Node): void => {
    const name = ts.isIdentifier(node) || ts.isPrivateIdentifier(node)
      || ts.isStringLiteralLike(node) ? node.text : undefined;
    const allowed = name === undefined || !Object.hasOwn(ALLOWED, name) ? undefined
      : ALLOWED[name];
    if (allowed !== undefined
        && !allowed.some((one) => one.file === fileName && within(node) === one.in)) {
      report(node, `${name} written outside its one caller`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return problems;
}

describe("the one way to a vendor's limit's notice", () => {
  it("is Notices.limitNotice, named by the host's noticeVendorLimit, named by Runs.#letGo",
     () => {
    const problems = [...workerSources()]
      .filter(([fileName]) => fileName.startsWith("owner/src/"))
      .flatMap(([fileName, source]) => strays(fileName, source));
    expect(problems).toEqual([]);
  });

  it("finds a stray however it is spelled", () => {
    const runs = "class Runs {\n  #limited() {\n    const tell = this.#host.noticeVendorLimit;\n" +
      "  }\n  #other() {\n    this.#host[\"noticeVendorLimit\"](s, null, null);\n  }\n}\n";
    expect(strays("owner/src/runs.ts", runs)).toEqual([
      "owner/src/runs.ts:3: noticeVendorLimit written outside its one caller",
      "owner/src/runs.ts:6: noticeVendorLimit written outside its one caller"]);
    const other = "function f(o) {\n  o.notices.limitNotice.call(o.notices, s, null, null, 1);\n" +
      "}\n";
    expect(strays("owner/src/other.ts", other)).toEqual([
      "owner/src/other.ts:2: limitNotice written outside its one caller"]);
  });

  it("allows the launcher's needs' notices property, not a member of that name elsewhere", () => {
    const launch = "export interface LauncherNeeds {\n" +
      "  readonly notices: Pick<Notices, \"limitNotice\">;\n}\n" +
      "export class Launcher {\n  notices() {\n" +
      "    return this.#o.notices.limitNotice(s, null, null, 1);\n  }\n}\n";
    expect(strays("owner/src/launch.ts", launch)).toEqual([
      "owner/src/launch.ts:6: limitNotice written outside its one caller"]);
    const merged = "export interface LauncherNeeds {\n" +
      "  readonly notices: Pick<Notices, \"limitNotice\">;\n}\n" +
      "export class LauncherNeeds {\n" +
      "  notices = this.o.notices.limitNotice(s, null, null, 1);\n}\n";
    expect(strays("owner/src/launch.ts", merged)).toEqual([
      "owner/src/launch.ts:5: limitNotice written outside its one caller"]);
  });
});
