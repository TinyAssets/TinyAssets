/**
 * The owner app's screens redraw through one helper (`app/app.js` `redraw`), which draws the
 * screen again at the place the owner is on, its argument with it, in a turn of its own. A
 * screen that called itself to redraw, with no argument, drew nothing on a page opened from a
 * link (`#devices/<code>`): that call's turn was not the page's, so its paint was dropped as
 * stale. And two quick redraws in one turn could paint the older answer last. So:
 * - no callback (an arrow or function expression: an act's or an event's) calls a function that
 *   draws a screen, one whose body asks `turnOf`;
 * - nothing calls a screen of `SCREENS` by its name, or through `SCREENS.<name>`,
 *   `SCREENS["<name>"]` or a name `SCREENS` is given;
 * - each `redraw` names a screen there.
 *
 * A screen's own dispatch to another in its body (`home`'s `return waitingOne(arg)`) is the
 * screen drawing, not a redraw, and stays.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const APP_JS = join(dirname(fileURLToPath(import.meta.url)), "..", "app", "app.js");

interface Found {
  /** The screens `SCREENS` names. */
  readonly screens: string[];
  /** Each call that draws a screen other than by `redraw`, at its line. */
  readonly direct: string[];
  /** Each `redraw` that names no screen, at its line. */
  readonly unknown: string[];
}

/** What `source` draws, and how. */
function screenCalls(source: string): Found {
  const file = ts.createSourceFile("app.js", source, ts.ScriptTarget.Latest, true);
  const screens: string[] = [];
  /** The functions whose body asks `turnOf`: each draws a screen. */
  const drawing = new Set<string>();
  /** `SCREENS`, and each name it is given (`const shown = SCREENS`). */
  const tables = new Set(["SCREENS"]);
  const calls: ts.CallExpression[] = [];
  const asks = (node: ts.Node): boolean => (ts.isCallExpression(node)
    && ts.isIdentifier(node.expression) && node.expression.text === "turnOf")
    || node.forEachChild(asks) === true;
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (node.name.text === "SCREENS") {
        node.forEachChild(function names(inner: ts.Node): void {
          if (ts.isShorthandPropertyAssignment(inner) || ts.isPropertyAssignment(inner)) {
            screens.push(inner.name.getText(file));
          }
          inner.forEachChild(names);
        });
      } else if (node.initializer !== undefined && ts.isIdentifier(node.initializer)
                 && node.initializer.text === "SCREENS") {
        tables.add(node.name.text);
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name !== undefined && node.body !== undefined
        && asks(node.body)) {
      drawing.add(node.name.text);
    }
    if (ts.isCallExpression(node)) {
      calls.push(node);
    }
    node.forEachChild(visit);
  };
  visit(file);
  /** Whether the nearest function around `node` is a callback, not a declared function. */
  const inCallback = (node: ts.Node): boolean => {
    for (let at = node.parent; at !== undefined; at = at.parent) {
      if (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) {
        return true;
      }
      if (ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) {
        return false;
      }
    }
    return false;
  };
  /** Whether `callee` reaches a screen through its table: `SCREENS.x`, or `SCREENS["x"]`. */
  const throughTable = (callee: ts.Expression): boolean =>
    (ts.isPropertyAccessExpression(callee) || (ts.isElementAccessExpression(callee)
      && ts.isStringLiteralLike(callee.argumentExpression)))
    && ts.isIdentifier(callee.expression) && tables.has(callee.expression.text);
  const at = (node: ts.Node) => `app.js:${file.getLineAndCharacterOfPosition(
    node.getStart(file)).line + 1}: ${node.getText(file)}`;
  return {
    screens,
    direct: calls.filter((call) => throughTable(call.expression)
      || (ts.isIdentifier(call.expression) && (screens.includes(call.expression.text)
        || (drawing.has(call.expression.text) && inCallback(call))))).map(at),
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

  it("would catch a screen called by its name, through its table or a callback, and a redraw " +
     "of no screen", () => {
    const source = [
      "function turnOf(section, arg) {}",
      "async function devices(arg = null) { const turn = turnOf(\"devices\", arg); }",
      "async function waitingOne(cardId) { const turn = turnOf(\"home\", cardId); }",
      "async function home(arg = null) { if (arg !== null) { return waitingOne(arg); } }",
      "function redraw(section) {}",
      "const act = async () => { await devices(); await redraw(\"device\"); };",
      "const again = () => waitingOne();",
      "const later = function () { return SCREENS.devices(); };",
      "const shown = SCREENS;",
      "shown[\"home\"]();",
      "const SCREENS = Object.freeze({ devices, home });",
    ].join("\n");
    expect(screenCalls(source)).toEqual({
      screens: ["devices", "home"],
      direct: ["app.js:6: devices()", "app.js:7: waitingOne()", "app.js:8: SCREENS.devices()",
               "app.js:10: shown[\"home\"]()"],
      unknown: ["app.js:6: redraw(\"device\")"],
    });
  });
});
