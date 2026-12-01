/**
 * The owner app's screens redraw through one helper (`app/app.js` `redraw`), which draws the
 * screen again at the place the owner is on, its argument with it. A screen that called itself
 * to redraw, with no argument, drew nothing on a page opened from a link (`#devices/<code>`):
 * that call's turn was not the page's, so its paint was dropped as stale. So no code calls a
 * screen of `SCREENS` by its name, and each `redraw` names a screen there.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const APP_JS = join(dirname(fileURLToPath(import.meta.url)), "..", "app", "app.js");

/** The screens `SCREENS` names, and every call in `source` that draws one other than `redraw`. */
function screenCalls(source: string): { screens: string[]; direct: string[]; unknown: string[] } {
  const file = ts.createSourceFile("app.js", source, ts.ScriptTarget.Latest, true);
  const screens: string[] = [];
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === "SCREENS") {
      node.forEachChild(function names(inner: ts.Node): void {
        if (ts.isShorthandPropertyAssignment(inner) || ts.isPropertyAssignment(inner)) {
          screens.push(inner.name.getText(file));
        }
        inner.forEachChild(names);
      });
    }
    if (ts.isCallExpression(node)) {
      calls.push(node);
    }
    node.forEachChild(visit);
  };
  visit(file);
  const at = (node: ts.Node) => `app.js:${file.getLineAndCharacterOfPosition(
    node.getStart(file)).line + 1}: ${node.getText(file)}`;
  return {
    screens,
    direct: calls.filter((call) => ts.isIdentifier(call.expression)
      && screens.includes(call.expression.text)).map(at),
    unknown: calls.filter((call) => ts.isIdentifier(call.expression)
      && call.expression.text === "redraw"
      && !(call.arguments.length >= 1 && ts.isStringLiteral(call.arguments[0]!)
           && screens.includes(call.arguments[0].text))).map(at),
  };
}

describe("the owner app's redraws", () => {
  it("go through `redraw`, never a screen's own call, and each names a screen", () => {
    const { screens, direct, unknown } = screenCalls(readFileSync(APP_JS, "utf8"));
    expect(screens).toEqual(expect.arrayContaining(["home", "devices", "keys", "data"]));
    expect(direct).toEqual([]);
    expect(unknown).toEqual([]);
  });

  it("would catch a screen called by its name, and a redraw of no screen", () => {
    const source = [
      "async function devices(arg = null) {}",
      "function redraw(section) {}",
      "const act = async () => { await devices(); await redraw(\"device\"); };",
      "const SCREENS = Object.freeze({ devices });",
    ].join("\n");
    expect(screenCalls(source)).toEqual({ screens: ["devices"],
                                          direct: ["app.js:3: devices()"],
                                          unknown: ["app.js:3: redraw(\"device\")"] });
  });
});
