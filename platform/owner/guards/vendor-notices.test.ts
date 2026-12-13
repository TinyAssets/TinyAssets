/**
 * The one let-go of a vendor's limit's notices (`untangle-2026-11/vendor-limit-move-2.md`
 * decision 2): a holding notice goes only where `#atLimit` lists no limit of its engine and
 * credential at any place, and only `Runs.#letGo` reads that. So no other path may remove or
 * replace a `vendor_limit` notice: twice a path that did (a run served at another place, an
 * upstream refusal on the same key) left a fire the limit held without its notice (reviews
 * 6096 and 6096a).
 *
 * In every owner source, a call that removes or replaces notices (`noticeOutdated`,
 * `noticeSaidGone`, and the store's own `outdated` and `saidGone`) of the type `VENDOR_LIMIT`
 * (the constant, or its value spelled) is inside `#letGo`; and in `runs.ts`, whose host calls
 * name the type as their first argument, the host's two are called nowhere else. A tripwire for
 * our own code's mistakes, as the alarm guard is.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { VENDOR_LIMIT } from "../../contract/src/run-events";
import { parse, reporter, workerSources } from "../../ci/kit/sources";

/** The calls that remove or replace notices: the run host's, and the store's own. */
const REMOVERS = new Set(["noticeOutdated", "noticeSaidGone", "outdated", "saidGone"]);
/** The one source whose `#letGo` may make them for a vendor's limit. */
const LETGO = { file: "owner/src/runs.ts", method: "#letGo" };

/** The name a call calls: a method's or a function's. */
function callee(call: ts.CallExpression): string | undefined {
  const { expression } = call;
  return ts.isPropertyAccessExpression(expression) ? expression.name.text
    : ts.isIdentifier(expression) ? expression.text : undefined;
}

/** Whether `node` names the vendor's limit's notice type. */
function vendorType(node: ts.Expression | undefined): boolean {
  return node !== undefined && ((ts.isIdentifier(node) && node.text === "VENDOR_LIMIT")
    || (ts.isStringLiteralLike(node) && node.text === VENDOR_LIMIT));
}

/** The method `node` is in, by its name as written (`#letGo`), or undefined. */
function methodOf(node: ts.Node): string | undefined {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    if (ts.isMethodDeclaration(at)) {
      return at.name.getText();
    }
  }
  return undefined;
}

/** Each call in `file` that removes or replaces a vendor's limit's notices outside `#letGo`. */
function strays(fileName: string, source: string): { problems: string[]; inLetGo: number } {
  const file = parse(fileName, source);
  const problems: string[] = [];
  const report = reporter(file, problems);
  let inLetGo = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = callee(node);
      const host = name === "noticeOutdated" || name === "noticeSaidGone";
      const vendor = name !== undefined && REMOVERS.has(name) && vendorType(node.arguments[0]);
      const allowed = fileName === LETGO.file && methodOf(node) === LETGO.method;
      if (vendor && allowed) {
        inLetGo += 1;
      } else if (vendor || (fileName === LETGO.file && host && !allowed)) {
        report(node, `${name} of a vendor's limit's notices outside Runs.#letGo`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { problems, inLetGo };
}

describe("a vendor's limit's notices", () => {
  it("are removed or replaced only by Runs.#letGo, which reads whether a limit stands",
     () => {
    const problems: string[] = [];
    let inLetGo = 0;
    for (const [fileName, source] of workerSources()) {
      if (!fileName.startsWith("owner/src/")) {
        continue;
      }
      const found = strays(fileName, source);
      problems.push(...found.problems);
      inLetGo += found.inLetGo;
    }
    expect(problems).toEqual([]);
    // Both of its ways are there: a notice replaced by the words told, and one let go.
    expect(inLetGo).toBe(2);
  });

  it("finds a stray: a host call or a store call of the type outside #letGo", () => {
    const stray = "class Runs {\n  #limited(run) {\n    this.#host.noticeOutdated(VENDOR_LIMIT, " +
      "s, w);\n  }\n  #letGo(run) {\n    this.#host.noticeSaidGone(VENDOR_LIMIT, s, w);\n  }\n}\n";
    expect(strays(LETGO.file, stray).problems).toEqual([
      `${LETGO.file}:3: noticeOutdated of a vendor's limit's notices outside Runs.#letGo`]);
    const store = `function f(o) {\n  o.notices.saidGone("${VENDOR_LIMIT}", s, w);\n}\n`;
    expect(strays("owner/src/other.ts", store).problems).toEqual([
      "owner/src/other.ts:2: saidGone of a vendor's limit's notices outside Runs.#letGo"]);
    const typed = "class Runs {\n  #other() {\n    this.#host.noticeSaidGone(type, s, w);\n" +
      "  }\n}\n";
    expect(strays(LETGO.file, typed).problems).toHaveLength(1);
  });
});
