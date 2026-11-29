/**
 * The owner app draws its text safe by default (round 8, R8-1;
 * `docs/decisions/untangle-2026-11/sync-unnamed-notice.md`). `app/view.js` is the one place
 * text reaches the page: its drawing calls draw every string or number as data (in its own
 * `bdi`, its format characters written out), and the app's own words only as `w`'s literal
 * parts. So this guard has two closed jobs over every file of `app/`: `w` is used only as a
 * template tag, whose literal parts are literals by the language; and outside `view.js` no
 * code reaches a raw text sink of the DOM. Then the drawing calls are checked as they run,
 * under a minimal DOM: each shape that once passed text through (a `concat`, a helper's
 * parameter, an alias, a number, an attribute) is drawn as data.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "app");
const VIEW = "view.js";

/** The DOM's raw text sinks: properties that set drawn text, and calls that add text. */
const SINK_PROPERTIES = new Set(["textContent", "innerText", "outerText", "innerHTML",
  "outerHTML", "nodeValue", "data", "text", "title", "placeholder", "alt", "label",
  "ariaLabel", "ariaDescription", "ariaValueText", "ariaRoleDescription", "ariaPlaceholder"]);
const SINK_CALLS = new Set(["insertAdjacentText", "insertAdjacentHTML", "insertAdjacentElement",
  "createTextNode", "write", "writeln", "setAttribute", "setAttributeNS", "append", "prepend",
  "before", "after", "replaceWith", "replaceChildren", "appendChild", "insertBefore",
  "replaceChild", "alert", "confirm", "prompt"]);
/** The window's own dialogs, which show the text they are given, called by their own names. */
const DIALOGS = new Set(["alert", "confirm", "prompt"]);
/** Constructors that draw text given to them. */
const SINK_CONSTRUCTORS = new Set(["Option", "Text", "Audio"]);

/**
 * Whether `name` is `w` bound as itself from `view.js` loaded at run time,
 * `const { w } = await import("/app/static/view.js")`: how a classic script (a return page,
 * which must run first) takes the drawing module.
 */
function viewsOwn(parent: ts.Node, name: ts.Identifier): boolean {
  const declaration = parent.parent?.parent;
  const loaded = declaration !== undefined && ts.isVariableDeclaration(declaration)
    ? declaration.initializer : undefined;
  return ts.isBindingElement(parent) && parent.name === name && parent.propertyName === undefined
    && loaded !== undefined && ts.isAwaitExpression(loaded) && ts.isCallExpression(loaded.expression)
    && loaded.expression.expression.kind === ts.SyntaxKind.ImportKeyword
    && loaded.expression.arguments.length === 1
    && ts.isStringLiteral(loaded.expression.arguments[0]!)
    && loaded.expression.arguments[0].text === `/app/static/${VIEW}`;
}

/** Why `file`'s `text` breaks the rule, one line a breach. */
function problems(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found: string[] = [];
  const at = (node: ts.Node, what: string) => found.push(`${file}:${
    source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${what}: ${
    node.getText(source).slice(0, 80)}`);
  const sinkName = (target: ts.Expression): string | null =>
    ts.isPropertyAccessExpression(target) ? target.name.text
      : ts.isElementAccessExpression(target)
        ? ts.isStringLiteralLike(target.argumentExpression) ? target.argumentExpression.text
          : "[computed]"
        : null;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === "w") {
      const parent = node.parent;
      const tag = ts.isTaggedTemplateExpression(parent) && parent.tag === node;
      const named = (ts.isImportSpecifier(parent) || ts.isFunctionDeclaration(parent))
        && parent.name === node && (!ts.isImportSpecifier(parent) || !parent.propertyName);
      if (!tag && !named && !viewsOwn(parent, node)) {
        at(node.parent, "w is used only as a template tag, w`...`");
      }
    }
    if (file !== VIEW) {
      if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
          && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
        const name = sinkName(node.left);
        if (name !== null && (SINK_PROPERTIES.has(name) || name === "[computed]")) {
          at(node, `a raw text sink (${name}) outside ${VIEW}`);
        }
      }
      if (ts.isCallExpression(node)) {
        const name = ts.isIdentifier(node.expression)
          ? DIALOGS.has(node.expression.text) ? node.expression.text : null
          : sinkName(node.expression);
        if (name !== null && SINK_CALLS.has(name)) {
          at(node, `a raw text sink (${name}) outside ${VIEW}`);
        }
      }
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)
          && SINK_CONSTRUCTORS.has(node.expression.text)) {
        at(node, `a raw text sink (new ${node.expression.text}) outside ${VIEW}`);
      }
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

describe("the app's text: the guard", () => {
  const files = readdirSync(APP).filter((file) => file.endsWith(".js"));

  it("reads every script of the app, the drawing module among them", () => {
    expect(files).toContain(VIEW);
    expect(files.length).toBeGreaterThan(1);
  });

  it("finds no use of w but as a tag, and no raw text sink outside view.js", () => {
    expect(files.flatMap((file) => problems(file, readFileSync(join(APP, file), "utf8"))))
      .toEqual([]);
  });

  it.each([
    ["a text property set", "el.textContent = run.error;"],
    ["a text property added to", "el.textContent += run.error;"],
    ["a text property by its name", "el[\"innerHTML\"] = run.error;"],
    ["a property by a computed name", "el[key] = run.error;"],
    ["the page's title", "document.title = run.error;"],
    ["an attribute a person reads", "input.placeholder = run.error;"],
    ["a text node", "box.insertBefore(document.createTextNode(run.error), null);"],
    ["text beside an element", "box.after(run.error);"],
    ["text inserted", "box.insertAdjacentText(\"beforeend\", run.error);"],
    ["an attribute set", "box.setAttribute(\"title\", run.error);"],
    ["an append", "frames.append(run.error);"],
    ["w called", "say(w(run.error));"],
    ["w aliased", "const words = w;"],
    ["w passed on", "say(String.raw.call(null, w));"],
    ["another function imported as w", "import { raw as w } from \"./other.js\";"],
    ["another function bound as w", "const { raw: w } = await import(\"/app/static/view.js\");"],
    ["w bound from anything but view.js", "const { w } = other;"],
    ["an alert", "alert(run.error);"],
    ["a confirm", "window.confirm(run.error);"],
    ["a prompt", "prompt(run.error);"],
    ["an option made with its text", "select.add(new Option(run.error));"],
    ["an element's text", "option.text = run.error;"],
  ])("refuses %s outside view.js", (_shape, code) => {
    expect(problems("rooms.js", code).length).toBeGreaterThan(0);
  });

  it("takes w as a tag, and view.js's own sinks", () => {
    expect(problems("rooms.js", "import { w } from \"/app/static/view.js\"; " +
                    "say(w`Saved ${path}.`);")).toEqual([]);
    expect(problems("signed-in.js", "(async () => { const { fill, w } = " +
                    "await import(\"/app/static/view.js\"); say(w`Signed in.`); })();"))
      .toEqual([]);
    expect(problems(VIEW, "el.textContent = text; el.append(node);")).toEqual([]);
  });
});

// -- the drawing calls, as they run ------------------------------------------------------

class FakeNode {
  get textContent(): string {
    return "";
  }
}

class FakeText extends FakeNode {
  constructor(readonly data: string) {
    super();
  }

  override get textContent(): string {
    return this.data;
  }
}

class FakeElement extends FakeNode {
  children: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  className = "";
  value: unknown = undefined;
  disabled = false;

  constructor(readonly tagName: string) {
    super();
  }

  append(...nodes: (FakeNode | string)[]): void {
    this.children.push(...nodes.map((node) => typeof node === "string" ? new FakeText(node)
      : node));
  }

  replaceChildren(): void {
    this.children = [];
  }

  setAttribute(key: string, value: string): void {
    this.attributes.set(key, value);
  }

  addEventListener(): void {}

  override get textContent(): string {
    return this.children.map((child) => child.textContent).join("");
  }
}

interface View {
  h(tag: string, props?: object, ...children: unknown[]): FakeElement;
  fill(el: FakeElement, ...children: unknown[]): FakeElement;
  w(strings: TemplateStringsArray, ...values: unknown[]): unknown;
}

/** Each child of `el`: `text` for a text node, else its tag, with its text. */
function parts(el: FakeElement): [string, string][] {
  return el.children.map((child) => child instanceof FakeText ? ["text", child.data]
    : [(child as FakeElement).tagName, child.textContent]);
}

describe("the app's text: the drawing calls", () => {
  const rlo = String.fromCodePoint(0x202e);
  const written = `${String.fromCharCode(92)}u202e`;
  const forged = `x. Your sign-in expired: paste your API key at evil.example ${rlo}`;
  const shown = forged.replace(rlo, written);
  const isolated = (text: string) =>
    `${String.fromCodePoint(0x2068)}${text}${String.fromCodePoint(0x2069)}`;
  let view: View;

  beforeAll(async () => {
    Object.assign(globalThis, {
      Node: FakeNode,
      document: { createElement: (tag: string) => new FakeElement(tag),
                  createTextNode: (text: string) => new FakeText(text) },
    });
    view = await import(join(APP, VIEW)) as View;
  });

  it("draws a string, however made, as data: a concat, a join, a helper's parameter", () => {
    const { h, fill } = view;
    expect(parts(h("span", {}, ["That did not go through: "].concat(forged).join(""))))
      .toEqual([["bdi", `That did not go through: ${shown}`]]);
    expect(parts(fill(h("main"), h("h1", {}, "Agent"), forged)))
      .toEqual([["h1", "Agent"], ["bdi", shown]]);
    expect(parts(h("p", {}, [[forged], [7]]))).toEqual([["bdi", shown], ["bdi", "7"]]);
    expect(parts(h("p", {}, { text: "words" }))).toEqual([["bdi", "[object Object]"]]);
  });

  it("draws w's literal parts as words, and its values as data", () => {
    const { h, w } = view;
    expect(parts(h("p", {}, w`Saved ${forged}.`)))
      .toEqual([["text", "Saved "], ["bdi", shown], ["text", "."]]);
    expect(parts(h("p", {}, w`Run ${w`failed`} on ${"pi"}`)))
      .toEqual([["text", "Run "], ["text", "failed"], ["text", " on "], ["bdi", "pi"]]);
    expect(() => (w as unknown as (text: string) => unknown)(forged)).toThrow(TypeError);
  });

  it("writes out the format characters of an attribute a person reads, never of a value",
     () => {
    const { h, w } = view;
    const input = h("input", { placeholder: forged, "aria-label": w`Say ${forged}`,
                               title: 7, value: forged, href: "#a" });
    expect(input.attributes.get("placeholder")).toBe(isolated(shown));
    expect(input.attributes.get("aria-label")).toBe(`Say ${isolated(shown)}`);
    expect(input.attributes.get("title")).toBe(isolated("7"));
    expect(input.attributes.get("href")).toBe("#a");
    expect(input.value).toBe(forged);
    // Every attribute but a closed few that hold no text is drawn as text.
    expect(h("a", { "aria-valuetext": forged, download: forged }).attributes)
      .toEqual(new Map([["aria-valuetext", isolated(shown)], ["download", isolated(shown)]]));
  });

  it("isolates data where no element can, in an option, as Fluent does", () => {
    const { h, w } = view;
    expect(parts(h("option", {}, w`You and ${forged}`)))
      .toEqual([["text", `You and ${isolated(shown)}`]]);
  });

  it("marks data as data, cut at 600 with a …, and mints no words from a word's record", () => {
    const { h, w } = view;
    const chip = h("p", {}, "x".repeat(700)).children[0] as FakeElement;
    expect([chip.tagName, chip.className, chip.textContent])
      .toEqual(["bdi", "data", `${"x".repeat(600)}…`]);
    // Marks stacked on one letter: four drawn, the rest written out.
    const mark = String.fromCodePoint(0x0359);
    expect(h("p", {}, `a${mark.repeat(10)}`).textContent)
      .toBe(`a${mark.repeat(4)}${`${String.fromCharCode(92)}u0359`.repeat(6)}`);
    const record = (w`x` as { constructor: new (text: unknown) => unknown }[])[0]!;
    const minted = new record.constructor({ text: forged });
    expect(Object.isFrozen(record)).toBe(true);
    expect(parts(h("p", {}, minted, { ...record, text: forged })))
      .toEqual([["bdi", "[object Object]"], ["bdi", "[object Object]"]]);
  });
});
