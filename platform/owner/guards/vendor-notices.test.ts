/**
 * The one way to a vendor's limit's notice (`untangle-2026-11/vendor-limit-move-2.md`
 * decision 2). The store refuses that type on every way but `Notices.limitNotice` (its
 * `general`, held by `test/notices.test.ts`), so no spelling of another call reaches it. This
 * guard holds the one way in: `limitNotice` is named only by the run host's
 * `noticeVendorLimit` (`launch.ts`), and that only by `Runs.#letGo`, which reads whether a
 * limit stands. A name counts wherever it is written whole, a reference, a property or a
 * string, so an alias of the method, a `.call` or an element access by its name is found as
 * a call is. A member of the store or the run host computed from anything but a literal (an
 * expression named `notices`, `#notices` or `#host`, as the owner's sources reach them) is
 * refused, so no name built from pieces reaches either. And the notice is told from the limits'
 * rows alone, so every row is written and ended where it is told again: text naming the table
 * `vendor_limits` is written only in `Runs.#atLimit` (the read), `Runs.#keep` (the one writer)
 * and `Runs.#end` (the one ender, which tells each subject again), beside the migrations and
 * restore's load list, which names it alone. What it cannot see: the guard reads syntax, not
 * types, so a store or host held under another name and then computed passes it, as does a
 * table name built from pieces.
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

/** The members a text naming the limits' table may be written in, as `within` names them. */
const TABLE_ALLOWED: ReadonlySet<string> = new Set([
  "MethodDeclaration Runs.#atLimit", "MethodDeclaration Runs.#keep",
  "MethodDeclaration Runs.#end"]);

/** The table whose rows the notice is told from. */
const TABLE = /\bvendor_limits\b/;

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

/** The names the owner's sources reach the notice store and the run host by. */
const HOLDERS: ReadonlySet<string> = new Set(["notices", "#notices", "#host"]);

/** The store's or the run host's name `expression` reaches it by, through casts; or none. */
function holder(expression: ts.Expression): string | undefined {
  let at = expression;
  while (ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isNonNullExpression(at)
         || ts.isTypeAssertionExpression(at) || ts.isSatisfiesExpression(at)) {
    at = at.expression;
  }
  const name = ts.isPropertyAccessExpression(at) ? at.name.text
    : ts.isIdentifier(at) ? at.text : undefined;
  return name !== undefined && HOLDERS.has(name) ? name : undefined;
}

/**
 * Each place in `fileName` that writes one of the names where it may not be, or computes a
 * member of the store or the run host from anything but a literal.
 */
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
    const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node)
      || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : undefined;
    if (text !== undefined && TABLE.test(text) && fileName !== "owner/src/schema.ts"
        && !(fileName === "owner/src/restore.ts" && text === "vendor_limits")
        && !(fileName === "owner/src/runs.ts" && TABLE_ALLOWED.has(within(node) ?? ""))) {
      report(node, "vendor_limits written outside Runs.#atLimit, #keep and #end");
    }
    if (ts.isElementAccessExpression(node) && !ts.isStringLiteralLike(node.argumentExpression)
        && !ts.isNumericLiteral(node.argumentExpression)) {
      const of = holder(node.expression);
      if (of !== undefined) {
        report(node, `a member of ${of} computed from a value, not named`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return problems;
}

describe("the one way to a vendor's limit's notice", () => {
  it("is Notices.limitNotice, named by the host's noticeVendorLimit, named by Runs.#letGo, " +
     "told from rows kept only by Runs.#keep and ended only by Runs.#end",
     () => {
    const problems = [...workerSources()]
      .filter(([fileName]) => fileName.startsWith("owner/src/"))
      .flatMap(([fileName, source]) => strays(fileName, source));
    expect(problems).toEqual([]);
  });

  it("finds a write or end of a limit's row outside #keep and #end", () => {
    const runs = "class Runs {\n  #end(now, where) {\n" +
      "    this.#sql.exec(`DELETE FROM vendor_limits WHERE ${where}`);\n  }\n" +
      "  endClient(client) {\n" +
      "    this.#sql.exec(\"DELETE FROM vendor_limits WHERE client = ?\", client);\n" +
      "    this.#sql.exec(`DELETE FROM ${t} WHERE x IN (SELECT y FROM vendor_limits)`);\n  }\n}\n";
    expect(strays("owner/src/runs.ts", runs)).toEqual([
      "owner/src/runs.ts:6: vendor_limits written outside Runs.#atLimit, #keep and #end",
      "owner/src/runs.ts:7: vendor_limits written outside Runs.#atLimit, #keep and #end"]);
    const restore = "const LOADS = [{ table: \"vendor_limits\" }];\n" +
      "sql.exec(\"DELETE FROM vendor_limits\");\n";
    expect(strays("owner/src/restore.ts", restore)).toEqual([
      "owner/src/restore.ts:2: vendor_limits written outside Runs.#atLimit, #keep and #end"]);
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
    const built = "function f(o, a) {\n" +
      "  (o.notices as any)[\"limit\" + \"Notice\"](s, null, null, 1);\n" +
      "  this.#host[`${a}VendorLimit`](s, null, null);\n  this.#notices![a](s);\n}\n";
    expect(strays("owner/src/other.ts", built)).toEqual([
      "owner/src/other.ts:2: a member of notices computed from a value, not named",
      "owner/src/other.ts:3: a member of #host computed from a value, not named",
      "owner/src/other.ts:4: a member of #notices computed from a value, not named"]);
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
