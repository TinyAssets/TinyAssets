/**
 * Nothing the app draws carries text its words could be taken for, unless a reason says why
 * (round 8, R8-1; `docs/decisions/untangle-2026-11/sync-unnamed-notice.md`). The guard parses
 * every file of `app/` and finds each value a drawing call takes as text: a child of `h` or
 * `fill`, `say`'s text and extras, `confirmed`'s, `action`'s and `field`'s words, an
 * `append`, a `textContent`, a drawn property (`placeholder`, `title`, `aria-label`, `alt`),
 * and every `${...}` of every template. A literal, a template or sum of such, a branch of
 * either, an element (`h`, `action`, `confirmed`, `field`) and what `factsShown` or
 * `frameLine` draw need no reason. Every other value must be in `DRAWN`, by its file, its
 * function and its source text, with one of `WHY`'s reasons; an entry nothing finds is
 * stale. So a new `say(someone.text)`, or a template that interpolates a new value, fails
 * here until its reason is written down.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "app");
const FILES = ["app.js", "view.js", "api.js", "connected.js", "signed-in.js"];

/** Calls whose value is an element, or text drawn as the run's own data, apart. */
const ELEMENTS = new Set(["h", "action", "confirmed", "field", "factsShown", "frameLine"]);

/** Each drawing call, and which of its arguments it draws as text. */
const DRAWS: Readonly<Record<string, (args: readonly ts.Expression[]) =>
  readonly (ts.Expression | undefined)[]>> = {
  h: (args) => args.slice(2),
  fill: (args) => args.slice(1),
  say: (args) => [args[0], ...args.slice(2)],
  confirmed: (args) => args.slice(0, 3),
  action: (args) => args.slice(0, 1),
  field: (args) => args.slice(0, 1),
};
const APPENDS = new Set(["append", "prepend", "replaceChildren"]);
const DRAWN_PROPS = new Set(["placeholder", "title", "aria-label", "alt"]);
const TEXT_SETS = new Set(["textContent", "innerText"]);

/** Why a value drawn as text cannot be taken for the app's words, or who owes that it can't. */
const WHY = {
  url: "not drawn: part of a URL, a request or a path the app hands a call",
  param: "a drawing helper's own parameter: each of its calls is checked here",
  node: "an element the app built, its own text checked where it is built",
  fact: "drawn by factsShown, apart from the app's words, its format characters written out",
  number: "a number or a date the app formats",
  closed: "a value of a closed set: the app's, the object's or the platform's own table",
  id: "an id the object or the platform makes (AGENT_ID, a run's, a principal's): ASCII",
  model: "a model id, held to MODEL_ID (printable ASCII, no space) at every source",
  record: "a source record's own data, in the repo, or a sign-in held to its signinShape",
  owner: "the owner's own: a name the owner gave, or the connection's vendor's at connect",
  doors: "the doors' own words",
  "owed-data": "data drawn beside the words, not yet isolated: owed (fix/app-vm-text)",
  "owed-outside": "an outside app's, a device's or a link's text: owed (fix/app-outside-names)",
  "owed-notice": "an owner notice's detail, which can name an agent file's text: owed " +
    "(fix/owner-notice-agent-text)",
} as const;

/** Every value the app draws as text that needs a reason: `file function: source`. */
const DRAWN: Readonly<Record<string, keyof typeof WHY>> = {
  "api.js (top): location.origin": "url",
  "api.js attach: location.host": "url",
  "api.js attach: query": "url",
  "api.js call: answer.status": "number",
  "api.js post: held.access_token": "url",
  "api.js post: path": "url",
  "api.js signIn: query": "url",
  "app.js (top): JSON.stringify(card.change, null, 2)": "owed-data",
  "app.js (top): access(client)": "owed-outside",
  "app.js (top): agent.display_name": "owed-outside",
  "app.js (top): answer.run": "id",
  "app.js (top): appOf(card.client, names)": "owed-outside",
  "app.js (top): card.act": "closed",
  "app.js (top): card.agent": "id",
  "app.js (top): card.conversation": "id",
  "app.js (top): card.door": "closed",
  "app.js (top): card.request": "owed-data",
  "app.js (top): card.request.display_name": "owed-data",
  "app.js (top): delivery": "owed-outside",
  "app.js (top): recipe": "owed-outside",
  "app.js (top): space": "owed-outside",
  "app.js access: s.agent": "id",
  "app.js access: s.capability": "closed",
  "app.js access: s.universe": "closed",
  "app.js agent: TALK_NOTE": "closed",
  "app.js agent: agentDir(name)": "url",
  "app.js agent: cancel": "node",
  "app.js agent: editor": "node",
  "app.js agent: files": "node",
  "app.js agent: frames": "node",
  "app.js agent: name": "id",
  "app.js agent: newFile": "node",
  "app.js agent: newFile.value.trim().replace(/^\\/+/, \"\")": "url",
  "app.js agent: said": "node",
  "app.js agent: state": "node",
  "app.js agentDir: name": "url",
  "app.js agents: a.agent": "id",
  "app.js agents: c.words": "closed",
  "app.js agents: checks": "node",
  "app.js agents: encodeURIComponent(a.agent)": "url",
  "app.js agents: s.display_name": "owed-outside",
  "app.js agents: when(a.created_at)": "number",
  "app.js apps: a": "id",
  "app.js apps: agent": "id",
  "app.js apps: app.name": "record",
  "app.js apps: c.scopes.length": "number",
  "app.js apps: codemode": "node",
  "app.js apps: every": "node",
  "app.js apps: mainAgent(a, kinds)": "node",
  "app.js apps: named(c)": "owed-outside",
  "app.js apps: picks": "node",
  "app.js apps: profile": "node",
  "app.js apps: t": "closed",
  "app.js apps: tool.title": "closed",
  "app.js apps: when(c.last_seen)": "number",
  "app.js asking: kind.asker(card, names)": "owed-outside",
  "app.js asking: kind.note(card)": "closed",
  "app.js asking: kind.title(card)": "owed-outside",
  "app.js asking: line": "param",
  "app.js asking: reply(kind.no, { class: \"danger\" })": "node",
  "app.js asking: reply(kind.yes)": "node",
  "app.js asking: when(card.filed_at)": "number",
  "app.js begin: inWords(view.code)": "closed",
  "app.js chain: m.body": "owed-data",
  "app.js chain: m.sender_id": "id",
  "app.js chain: when(m.created_at)": "number",
  "app.js connect: key": "node",
  "app.js connect: record.display_name": "record",
  "app.js connect: view.display_name": "owner",
  "app.js create: JSON.stringify(file, null, 2)": "url",
  "app.js create: agentDir(chosen)": "url",
  "app.js create: chosen": "url",
  "app.js create: encodeURIComponent(chosen)": "url",
  "app.js data: MISSING.export": "closed",
  "app.js data: account.usage.entries": "number",
  "app.js data: bytes(account.usage.chunk_bytes + account.usage.inline_bytes)": "number",
  "app.js data: bytes(entry.size)": "number",
  "app.js data: editor": "node",
  "app.js data: encodeURIComponent(entry.path)": "url",
  "app.js data: encodeURIComponent(parent)": "url",
  "app.js data: entry.path.split(\"/\").at(-1)": "owed-data",
  "app.js devices: SYSTEMS[d.os]": "closed",
  "app.js devices: SYSTEMS[p.os]": "closed",
  "app.js devices: d.name": "owed-outside",
  "app.js devices: d.os": "closed",
  "app.js devices: p.name": "owed-outside",
  "app.js devices: p.os": "closed",
  "app.js devices: p.user_code": "id",
  "app.js devices: when(d.seen_at)": "number",
  "app.js devices: when(p.created_at)": "number",
  "app.js doorbell: agent.display_name": "owed-outside",
  "app.js doorbell: k.agents": "closed",
  "app.js edit: area": "node",
  "app.js edit: heading": "node",
  "app.js edit: kept": "node",
  "app.js edit: read.why": "doors",
  "app.js ensureDirs: parts.slice(0, i)": "url",
  "app.js heads: row.collection": "owed-data",
  "app.js heads: row.head": "owed-data",
  "app.js heads: row.row_id": "owed-data",
  "app.js heads: row.writer": "id",
  "app.js history: encodeURIComponent(run.agent)": "url",
  "app.js history: mail": "node",
  "app.js history: next": "url",
  "app.js history: run.agent": "id",
  "app.js history: run.code": "closed",
  "app.js history: run.conversation_id": "id",
  "app.js history: run.engine": "id",
  "app.js history: run.state": "closed",
  "app.js history: t": "closed",
  "app.js history: when(run.settled_at)": "number",
  "app.js history: when(run.started_at)": "number",
  "app.js home: asking(card, names, () => home())": "node",
  "app.js home: bytes(mine.storage_bytes)": "number",
  "app.js home: bytes(used)": "number",
  "app.js home: linked(n.detail)": "node",
  "app.js home: mine.sandboxes": "number",
  "app.js home: n.type.replace(/_/g, \" \")": "closed",
  "app.js home: planLine(\"Free\", account.tiers.free)": "node",
  "app.js home: planLine(\"Paid\", account.tiers.paid)": "node",
  "app.js home: when(n.at)": "number",
  "app.js keys: c.name": "owner",
  "app.js keys: c.scopes.length": "number",
  "app.js keys: key.key": "id",
  "app.js keys: minted": "node",
  "app.js keys: when(c.first_seen)": "number",
  "app.js linked: RESOURCE": "url",
  "app.js linked: word": "owed-notice",
  "app.js listFiles: bytes(entry.size)": "number",
  "app.js listFiles: entry.path.slice(agentDir(name).length + 1)": "owed-data",
  "app.js listFiles: new Date(entry.mtime_ms).toLocaleString()": "number",
  "app.js mainAgent: doorbell(agent, kinds)": "node",
  "app.js mainAgent: name": "owed-outside",
  "app.js modelLine: preview.engine": "id",
  "app.js modelLine: preview.model": "model",
  "app.js modelLine: preview.source": "owner",
  "app.js modelLine: who": "param",
  "app.js paint: children": "param",
  "app.js planLine: String(numbers.sandboxes)": "number",
  "app.js planLine: bytes(numbers.storage_bytes)": "number",
  "app.js planLine: name": "param",
  "app.js render: SECTIONS.find(([id]) => id === section)[1]": "closed",
  "app.js render: id": "url",
  "app.js render: label": "closed",
  "app.js reply: side.said(await call(side.route, answer), card)": "owed-outside",
  "app.js reply: side.words": "closed",
  "app.js rooms: a.agent": "id",
  "app.js rooms: heads(board.rows)": "node",
  "app.js rooms: heads(inbox.rooms.rows)": "node",
  "app.js rooms: m.body": "owed-data",
  "app.js rooms: m.room_id": "id",
  "app.js rooms: m.sender_id": "id",
  "app.js rooms: when(m.created_at)": "number",
  "app.js say: extra": "param",
  "app.js say: kind": "param",
  "app.js say: text": "param",
  "app.js serverKey: header": "node",
  "app.js serverKey: key": "node",
  "app.js serverKey: scheme": "node",
  "app.js serverKey: url": "node",
  "app.js serverKey: view.display_name": "owner",
  "app.js settle: run.state": "closed",
  "app.js show: code": "node",
  "app.js show: new URL(view.url).hostname": "record",
  "app.js show: record.display_name": "record",
  "app.js show: record.signin.use.sandbox.citation": "record",
  "app.js show: record.signin.use.sandbox.verdict": "record",
  "app.js show: view.code": "record",
  "app.js show: view.host": "record",
  "app.js showModel: modelLine(\"A run on your schedule, now\", unattended)": "node",
  "app.js showModel: modelLine(\"A run you start now\", attended)": "node",
  "app.js showRun: run.engine": "id",
  "app.js showRun: run.model": "model",
  "app.js showRun: run.state": "closed",
  "app.js showRun: why": "node",
  "app.js showSaid: from": "param",
  "app.js showSaid: text": "param",
  "app.js signinEnded: SIGNIN_REFUSED[event.reason]": "closed",
  "app.js signinEnded: record.display_name": "record",
  "app.js sources: String(c.models.length)": "number",
  "app.js sources: c.display_name": "owner",
  "app.js sources: c.status": "closed",
  "app.js sources: connect(record)": "node",
  "app.js sources: record.display_name": "record",
  "app.js sources: serverKey()": "node",
  "app.js sources: t": "closed",
  "app.js sources: when(c.created_at)": "number",
  "app.js versions: c.op": "closed",
  "app.js versions: c.writer": "id",
  "app.js versions: when(c.at)": "number",
  "app.js waitingOne: NOT_WAITING": "closed",
  "app.js waitingOne: asking(cards[0], names, () => waitingOne(cardId))": "node",
  "app.js watch: signinEnded(record, event)": "node",
  "app.js writeNew: path": "url",
  "connected.js (top): answer.status": "number",
  "connected.js (top): body.display_name": "owner",
  "connected.js (top): body.error": "doors",
  "connected.js (top): tokens.access_token": "url",
  "connected.js shown: text": "param",
  "signed-in.js (top): again": "owed-outside",
  "signed-in.js (top): error": "owed-outside",
  "signed-in.js (top): location.origin": "url",
  "signed-in.js (top): reason.slice(1)": "owed-outside",
  "signed-in.js (top): reason[0].toUpperCase()": "owed-outside",
  "signed-in.js (top): said": "owed-outside",
  "signed-in.js shown: text": "param",
  "view.js action: text": "param",
  "view.js append: String(child)": "param",
  "view.js append: child": "param",
  "view.js bytes: units[unit]": "closed",
  "view.js bytes: value": "number",
  "view.js bytes: value.toFixed(value < 10 ? 1 : 0)": "number",
  "view.js confirmed: question": "param",
  "view.js confirmed: sure": "param",
  "view.js confirmed: text": "param",
  "view.js diskBytes: Math.round(n / 1e6)": "number",
  "view.js diskBytes: gb.toFixed(1)": "number",
  "view.js diskLowWords: diskBytes(free_bytes)": "number",
  "view.js diskLowWords: diskBytes(store_bytes)": "number",
  "view.js diskLowWords: diskBytes(total_bytes)": "number",
  "view.js eventShown: Math.round(event.match_ms / 1000)": "number",
  "view.js eventShown: REFUSED[event.code]": "closed",
  "view.js eventShown: SKIPPED[code]": "closed",
  "view.js eventShown: code": "closed",
  "view.js factsShown: part.slice(0, left)": "fact",
  "view.js field: hint": "param",
  "view.js field: input": "param",
  "view.js field: label": "param",
  "view.js frameLine: String(JSON.stringify(value))": "fact",
  "view.js frameLine: frame.kind": "closed",
  "view.js frameLine: key": "fact",
  "view.js frameLine: words": "param",
  "view.js inert: hex": "number",
  "view.js inert: hex.padStart(4, \"0\")": "number",
  "view.js refusedShown: bytes.toLocaleString(\"en-US\")": "number",
  "view.js refusedShown: max_bytes.toLocaleString(\"en-US\")": "number",
  "view.js scratchWords: diskBytes(free_bytes)": "number",
  "view.js scratchWords: diskBytes(freed_bytes)": "number",
  "view.js scratchWords: diskBytes(total_bytes)": "number",
  "view.js unappliedWords: max.toLocaleString(\"en\")": "number",
  "view.js unappliedWords: over": "number",
  "view.js unappliedWords: past.toLocaleString(\"en\")": "number",
  "view.js unappliedWords: said": "node",
  "view.js unappliedWords: states.toLocaleString(\"en\")": "number",
  "view.js unnamedWords: count": "param",
  "view.js unnamedWords: shown": "param",
};

/** The innermost named function around `node`, or `(top)`. */
function within(node: ts.Node): string {
  for (let at = node.parent; at !== undefined; at = at.parent) {
    if (ts.isFunctionDeclaration(at) && at.name !== undefined) {
      return at.name.text;
    }
    if ((ts.isArrowFunction(at) || ts.isFunctionExpression(at))
        && ts.isVariableDeclaration(at.parent) && ts.isIdentifier(at.parent.name)) {
      return at.parent.name.text;
    }
  }
  return "(top)";
}

/** Each value `file` draws as text that needs a reason, by its `DRAWN` key. */
function needing(file: string): Set<string> {
  const source = ts.createSourceFile(file, readFileSync(join(APP, file), "utf8"),
                                     ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found = new Set<string>();
  const returns = (body: ts.ConciseBody): void => {
    if (!ts.isBlock(body)) {
      drawn(body);
      return;
    }
    const walk = (node: ts.Node): void => {
      if (ts.isReturnStatement(node)) {
        drawn(node.expression);
      } else if (!ts.isFunctionLike(node)) {
        node.forEachChild(walk);
      }
    };
    body.forEachChild(walk);
  };
  const drawn = (value: ts.Expression | undefined): void => {
    if (value === undefined || ts.isStringLiteral(value)
        || ts.isNoSubstitutionTemplateLiteral(value) || ts.isNumericLiteral(value)
        || [ts.SyntaxKind.NullKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword]
          .includes(value.kind)) {
      return;
    }
    if (ts.isTemplateExpression(value)) {
      value.templateSpans.forEach((span) => drawn(span.expression));
    } else if (ts.isParenthesizedExpression(value) || ts.isAwaitExpression(value)
               || ts.isSpreadElement(value)) {
      drawn(value.expression);
    } else if (ts.isConditionalExpression(value)) {
      drawn(value.whenTrue);
      drawn(value.whenFalse);
    } else if (ts.isBinaryExpression(value)
               && value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      drawn(value.right);
    } else if (ts.isBinaryExpression(value) && [ts.SyntaxKind.PlusToken,
      ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken]
      .includes(value.operatorToken.kind)) {
      drawn(value.left);
      drawn(value.right);
    } else if (ts.isArrayLiteralExpression(value)) {
      value.elements.forEach(drawn);
    } else if (ts.isCallExpression(value) && ts.isIdentifier(value.expression)
               && ELEMENTS.has(value.expression.text)) {
      // an element, or the run's own text drawn apart
    } else if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression)
               && ["map", "flatMap"].includes(value.expression.name.text)
               && value.arguments[0] !== undefined
               && (ts.isArrowFunction(value.arguments[0])
                   || ts.isFunctionExpression(value.arguments[0]))) {
      returns(value.arguments[0].body);
    } else if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression)
               && ["join", "filter", "concat"].includes(value.expression.name.text)) {
      drawn(value.expression.expression);
    } else {
      found.add(`${file} ${within(value)}: ${value.getText(source).replace(/\s+/g, " ")}`);
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && Object.hasOwn(DRAWS, callee.text)) {
        DRAWS[callee.text]!(node.arguments).forEach(drawn);
      }
      if (ts.isPropertyAccessExpression(callee) && APPENDS.has(callee.name.text)) {
        node.arguments.forEach(drawn);
      }
      const props = node.arguments[1];
      if (ts.isIdentifier(callee) && callee.text === "h" && props !== undefined
          && ts.isObjectLiteralExpression(props)) {
        for (const prop of props.properties) {
          if (ts.isPropertyAssignment(prop)
              && DRAWN_PROPS.has(prop.name.getText(source).replace(/["']/g, ""))) {
            drawn(prop.initializer);
          }
        }
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && ts.isPropertyAccessExpression(node.left) && TEXT_SETS.has(node.left.name.text)) {
      drawn(node.right);
    }
    if (ts.isTemplateExpression(node)) {
      node.templateSpans.forEach((span) => drawn(span.expression));
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

describe("the app's drawn text", () => {
  const found = new Set(FILES.flatMap((file) => [...needing(file)]));

  it("draws no value as text without a reason it cannot be taken for the app's words", () => {
    expect([...found].filter((key) => !Object.hasOwn(DRAWN, key))).toEqual([]);
  });

  it("keeps no reason for a value it no longer draws", () => {
    expect(Object.keys(DRAWN).filter((key) => !found.has(key))).toEqual([]);
  });
});
