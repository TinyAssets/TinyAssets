/**
 * No module-level mutable state in a Worker's source, and no code run at load (ADR-032): the
 * rule, which `ci/guards/module-state.test.ts` holds over every Worker's source.
 *
 * Objects of one class can share an isolate, so anything a module keeps at top level is
 * shared across owners. Per-owner data lives only in the object's storage. A module runs no
 * code at load either, so a bundler may leave out one nothing reads
 * (`ci/guards/side-effects.test.ts`).
 *
 * The rule reads a source's top level by tables that name every kind a statement can be
 * (`STATEMENTS`), an expression (`EXPRESSIONS`) and a member of a literal or a class
 * (`MEMBERS`), each as allowed, refused, or read further; `module-state.test.ts` holds that
 * they name every kind TypeScript has there, so a kind no one has read is refused, never
 * passed. At top level a module may import, export, declare types and functions, declare a
 * class or a const enum, and bind a `const` name (never a pattern) to a value that cannot
 * change and that no code of anyone's makes:
 * - a primitive (a `Symbol(...)` among them), a function, a regex without `g` or `y` (whose
 *   `lastIndex` is state), one built from text, or `Object.freeze` of a literal of the same,
 *   which may spread a record frozen so (one record derived from another);
 * - where a value is made into a primitive (a template's spans, arithmetic, a comparison, a
 *   computed key, `Symbol`'s description, a regex's text), it is one already: a literal, or
 *   a `const`, a frozen record's field or an import from another `src/` read back to the
 *   literal it was made of (the rule reads every `src/` together for that), or a JSON
 *   module's data, which only the built-ins' own `toString` makes one; so no `toString`,
 *   `valueOf` or `Symbol.toPrimitive` of anyone's runs;
 * - no literal holds such a hook, a getter or a `__proto__`, a computed key whose text the
 *   source does not show holds only a primitive, and `Object`, `RegExp` and `Symbol` are the
 *   built-ins, not a name of the module's own;
 * - a class extends a name alone and has no decorator, no static block, no static hook, and
 *   no static that is not readonly; a computed member name is a key as above.
 * Anything else (`let`, `var`, a pattern, a bare object or array, `new`, a call, a member
 * read but of a primitive, `in`, `instanceof`, an assignment, a statement) is refused.
 *
 * What a source's text cannot show is outside it: a value that throws at load (a BigInt
 * mixed with a number, a regex text that does not parse, a symbol made into text, a `const`
 * read before it is bound), what a class from outside `src/` runs when one extends it (a
 * getter on its `prototype`; a class is never made a primitive), and a built-in changed
 * before load by code outside every `src/`.
 *
 * The global object is shared the same way, so nothing anywhere in a source, at top
 * level or inside a body, writes through it (`globalWrites`), nor through a built-in
 * global it holds (`Math`, `console`, `Object.prototype`, `crypto`, `JSON` and the rest):
 * a member written, or a built-in handed to a call that changes it
 * (`Object.defineProperty(Math, ...)`). Every script extension a bundler takes is
 * scanned, not only `.ts`.
 *
 * Each finding names the symbol it is about: the binding, `Class.member`, or the global
 * member written. A Worker that keeps state by design says so in its own `guards/rules.ts`,
 * as `MODULE_STATE`: each exemption a file, a symbol and its reason. Nothing else is exempt,
 * and an exemption whose finding is gone fails, so the list only shrinks.
 */
import { posix } from "node:path";

import ts from "typescript";

import { parse } from "./sources.ts";

/** A symbol a Worker keeps in module state by design, in one of its files, and why. */
export interface Exemption {
  /** Its file, by path from `platform/`. */
  readonly file: string;
  /** The symbol, as a finding names it. */
  readonly symbol: string;
  readonly reason: string;
}

/** One finding: where, the symbol it is about, and what is wrong. */
export interface Finding {
  readonly line: number;
  readonly symbol: string;
  readonly what: string;
}

/** An export of another module, by the module's specifier and the export's name. */
interface Binding {
  readonly from: string;
  /** The export's name there: `default`, `*` for the module whole, or its own name. */
  readonly name: string;
}

/** A source parsed, with what its top level binds. */
interface Module {
  readonly path: string;
  readonly file: ts.SourceFile;
  /** Each name a top-level `const` binds, to the value it is made of. */
  readonly consts: ReadonlyMap<string, ts.Expression>;
  /** Each name an import binds (not a type's): the export it names. */
  readonly imports: ReadonlyMap<string, Binding>;
  /** Each name it exports: its own name for it, or another module's export. */
  readonly exports: ReadonlyMap<string, string | Binding>;
  /** Each module it exports whole (`export * from`). */
  readonly everything: readonly string[];
  /** Every name its top level binds, any way. */
  readonly bound: ReadonlySet<string>;
  /** Each name a JSON module's import binds: data, which no code of anyone's makes or reads. */
  readonly data: ReadonlySet<string>;
  /** The module a specifier of its names, when it is another `src/` the rule holds. */
  resolve(from: string): Module | undefined;
}

/** The extensions an import may leave off, in the order a bundler tries them. */
const RESOLVED = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", "/index.ts"];

/** Each source of `sources` (by path from `platform/`) as a module, parsed once. */
function modules(sources: ReadonlyMap<string, string>): (path: string) => Module | undefined {
  const parsed = new Map<string, Module>();
  const module = (path: string): Module | undefined => {
    const source = sources.get(path);
    if (source === undefined) {
      return undefined;
    }
    let made = parsed.get(path);
    if (made === undefined) {
      made = bindings(path, parse(path, source), (from) => {
        if (!from.startsWith(".")) {
          return undefined;
        }
        const target = posix.normalize(posix.join(posix.dirname(path), from));
        const found = RESOLVED.map((tail) => `${target}${tail}`)
          .find((each) => /^[^/]+\/src\//.test(each) && sources.has(each));
        return found === undefined ? undefined : module(found);
      });
      parsed.set(path, made);
    }
    return made;
  };
  return module;
}

/** Each name a binding pattern binds. */
function names(name: ts.BindingName): string[] {
  return ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : names(element.name));
}

function exported(node: ts.Node): boolean {
  return ts.canHaveModifiers(node)
    && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

/** What `file`'s top level binds, imports and exports. */
function bindings(path: string, file: ts.SourceFile,
                  resolve: (from: string) => Module | undefined): Module {
  const consts = new Map<string, ts.Expression>();
  const imports = new Map<string, Binding>();
  const exports = new Map<string, string | Binding>();
  const everything: string[] = [];
  const bound = new Set<string>();
  const data = new Set<string>();
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      const from = statement.moduleSpecifier.text;
      if (clause?.name !== undefined) {
        bound.add(clause.name.text);
        if (statement.attributes?.elements.some((each) => each.name.text === "type"
            && ts.isStringLiteral(each.value) && each.value.text === "json") === true) {
          data.add(clause.name.text);
        }
        imports.set(clause.name.text, { from, name: "default" });
      }
      const named = clause?.namedBindings;
      if (named !== undefined && ts.isNamespaceImport(named)) {
        bound.add(named.name.text);
        imports.set(named.name.text, { from, name: "*" });
      } else if (named !== undefined) {
        for (const element of named.elements) {
          bound.add(element.name.text);
          if (!clause!.isTypeOnly && !element.isTypeOnly) {
            imports.set(element.name.text,
                        { from, name: (element.propertyName ?? element.name).text });
          }
        }
      }
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) {
      const from = statement.moduleSpecifier !== undefined
        && ts.isStringLiteral(statement.moduleSpecifier)
        ? statement.moduleSpecifier.text : undefined;
      const clause = statement.exportClause;
      if (clause === undefined) {
        if (from !== undefined) {
          everything.push(from);
        }
      } else if (ts.isNamespaceExport(clause)) {
        if (from !== undefined) {
          exports.set(clause.name.text, { from, name: "*" });
        }
      } else {
        for (const element of clause.elements.filter((each) => !each.isTypeOnly)) {
          const own = (element.propertyName ?? element.name).text;
          exports.set(element.name.text, from === undefined ? own : { from, name: own });
        }
      }
    } else if (ts.isVariableStatement(statement)) {
      const constant = (statement.declarationList.flags & ts.NodeFlags.BlockScoped)
        === ts.NodeFlags.Const;
      for (const declaration of statement.declarationList.declarations) {
        for (const name of names(declaration.name)) {
          bound.add(name);
          if (exported(statement)) {
            exports.set(name, name);
          }
        }
        if (constant && ts.isIdentifier(declaration.name) && declaration.initializer) {
          consts.set(declaration.name.text, declaration.initializer);
        }
      }
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
                || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)
                || ts.isImportEqualsDeclaration(statement))
               && statement.name !== undefined && ts.isIdentifier(statement.name)) {
      bound.add(statement.name.text);
      if (exported(statement)) {
        exports.set(statement.name.text, statement.name.text);
      }
    }
  }
  return { path, file, consts, imports, exports, everything, bound, data, resolve };
}

/** A test of a value where it was made, in the module that made it. */
type Accept = (value: ts.Expression, at: Module, seen: ReadonlySet<string>) => boolean;

/**
 * Whether the value `name` names in `at` is one `accept` takes, read through `const`s and
 * imports from another `src/` back to the value it was made of. A name bound any other way
 * (a function, a class, a global, an import from outside) is not.
 */
function named(at: Module, name: string, seen: ReadonlySet<string>, accept: Accept): boolean {
  const key = `${at.path}#${name}`;
  if (seen.has(key)) {
    return false;
  }
  const next = new Set(seen).add(key);
  const made = at.consts.get(name);
  if (made !== undefined) {
    return accept(made, at, next);
  }
  const imported = at.imports.get(name);
  const there = imported === undefined ? undefined : at.resolve(imported.from);
  return there !== undefined && exportOf(there, imported!.name, next, accept);
}

/** Whether `name`, as `at` exports it, is a value `accept` takes (`named`). */
function exportOf(at: Module, name: string, seen: ReadonlySet<string>,
                  accept: Accept): boolean {
  const key = `${at.path}#export ${name}`;
  if (seen.has(key)) {
    return false;
  }
  const next = new Set(seen).add(key);
  const own = at.exports.get(name);
  if (typeof own === "string") {
    return named(at, own, next, accept);
  }
  if (own !== undefined) {
    const there = at.resolve(own.from);
    return there !== undefined && exportOf(there, own.name, next, accept);
  }
  return name !== "default" && at.everything.some((from) => {
    const there = at.resolve(from);
    return there !== undefined && exportOf(there, name, next, accept);
  });
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (wrapper(current)) {
    current = current.expression;
  }
  return current;
}

/** The operators that make each operand a primitive, which runs its hook if it has one. */
const COERCING = new Set([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.AsteriskAsteriskToken, ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken, ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

/** The operators that read each operand as it is: no hook of it runs. */
const PLAIN = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.CommaToken,
]);

/** The prefix operators that make their operand a number. */
const NUMERIC = new Set([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.TildeToken,
]);

/**
 * Whether `node` is a primitive, so making it one runs no hook: a literal; a template, a
 * numeric prefix, or an arithmetic, bitwise or comparing operator, whose result is one and
 * whose operands make one running no code (`coercible`); `!`, `&&`, `||`, `??` or `,` of
 * primitives; or a name or a frozen record's member read back to one (`named`, `chain`).
 */
function primitive(node: ts.Expression, at: Module, seen: ReadonlySet<string>): boolean {
  const value = unwrap(node);
  switch (value.kind) {
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.NumericLiteral:
    case ts.SyntaxKind.BigIntLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
    case ts.SyntaxKind.TrueKeyword:
    case ts.SyntaxKind.FalseKeyword:
    case ts.SyntaxKind.NullKeyword:
      return true;
    default:
      break;
  }
  if (ts.isTemplateExpression(value)) {
    return value.templateSpans.every((span) => coercible(span.expression, at, seen));
  }
  if (ts.isPrefixUnaryExpression(value)) {
    return (NUMERIC.has(value.operator) || value.operator === ts.SyntaxKind.ExclamationToken)
      && coercible(value.operand, at, seen);
  }
  if (ts.isBinaryExpression(value)) {
    const operator = value.operatorToken.kind;
    return COERCING.has(operator)
      ? coercible(value.left, at, seen) && coercible(value.right, at, seen)
      : PLAIN.has(operator) && primitive(value.left, at, seen) && primitive(value.right, at, seen);
  }
  if (ts.isIdentifier(value)) {
    return named(at, value.text, seen, primitive);
  }
  return chain(value, at, seen, primitive);
}

/**
 * Whether making `node` a primitive runs no code of anyone's: it is one, or it is a JSON
 * module's data, which only the built-ins' own `toString` makes one.
 */
function coercible(node: ts.Expression, at: Module, seen: ReadonlySet<string>): boolean {
  return primitive(node, at, seen) || data(node, at);
}

/** Whether `node` reads a JSON module's data: its import's name, then members by plain keys. */
function data(node: ts.Expression, at: Module): boolean {
  const value = unwrap(node);
  if (ts.isIdentifier(value)) {
    return at.data.has(value.text);
  }
  return access(value) !== undefined
    && data((value as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression, at);
}

/** The key a plain member read reads (`a.b`, `a["b"]`, `a[0]`), or undefined. */
function access(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node) && node.questionDotToken === undefined
      && ts.isIdentifier(node.name)) {
    return node.name.text;
  }
  if (ts.isElementAccessExpression(node) && node.questionDotToken === undefined) {
    const argument = unwrap(node.argumentExpression);
    return ts.isStringLiteralLike(argument) || ts.isNumericLiteral(argument)
      ? argument.text : undefined;
  }
  return undefined;
}

/**
 * Whether the member read `node`, plain keys from one name, reads a value `accept` takes:
 * the first key an export of a module imported whole, or each a field of a frozen literal
 * (`fieldOf`), read through `const`s and imports (`named`).
 */
function chain(node: ts.Expression, at: Module, seen: ReadonlySet<string>,
               accept: Accept): boolean {
  const keys: string[] = [];
  let root = unwrap(node);
  for (let field = access(root); field !== undefined; field = access(root)) {
    keys.unshift(field);
    root = unwrap((root as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression);
  }
  if (keys.length === 0 || !ts.isIdentifier(root)) {
    return false;
  }
  const imported = at.imports.get(root.text);
  if (imported?.name === "*") {
    const there = at.resolve(imported.from);
    return there !== undefined
      && exportOf(there, keys[0]!, seen, keys.slice(1).reduceRight(fieldOf, accept));
  }
  return named(at, root.text, seen, keys.reduceRight(fieldOf, accept));
}

/**
 * A test of a record's field `field`: the record `Object.freeze` made of a literal, and the
 * field the last member that makes it (a spread's, read the same way) a value `then` takes.
 */
function fieldOf(then: Accept, field: string): Accept {
  return (value, at, seen) => {
    const made = unwrap(value);
    if (!freezing(made, at)) {
      return false;
    }
    const record = unwrap(made.arguments[0]!);
    if (ts.isArrayLiteralExpression(record)) {
      const element = /^\d+$/.test(field) ? record.elements[Number(field)] : undefined;
      return element !== undefined && !ts.isSpreadElement(element)
        && !ts.isOmittedExpression(element) && then(element, at, seen);
    }
    if (!ts.isObjectLiteralExpression(record)) {
      return false;
    }
    for (const member of [...record.properties].reverse()) {
      if (ts.isSpreadAssignment(member)) {
        const from = unwrap(member.expression);
        return ts.isIdentifier(from) && named(at, from.text, seen, fieldOf(then, field));
      }
      const name = member.name === undefined ? undefined : key(member.name, at);
      if (name === UNSEEN) {
        return false;
      }
      if (name === field) {
        return ts.isPropertyAssignment(member) ? then(member.initializer, at, seen)
          : ts.isShorthandPropertyAssignment(member) && named(at, member.name.text, seen, then);
      }
    }
    return false;
  };
}

/** Whether `node` names the built-in `global` (the module binds no name of its own so). */
function builtin(node: ts.Expression, global: string, at: Module): boolean {
  return ts.isIdentifier(node) && node.text === global && !at.bound.has(global);
}

/** Whether `node` is `Object.freeze` of one argument, the built-in's, called plainly. */
function freezing(node: ts.Expression, at: Module): node is ts.CallExpression {
  return ts.isCallExpression(node) && node.questionDotToken === undefined
    && node.arguments.length === 1 && ts.isPropertyAccessExpression(node.expression)
    && node.expression.questionDotToken === undefined
    && node.expression.name.text === "freeze" && builtin(node.expression.expression, "Object", at);
}

/** Whether `node` is the built-in `Symbol(...)`, called plainly. */
function symbolCall(node: ts.Expression, at: Module): node is ts.CallExpression {
  const value = unwrap(node);
  return ts.isCallExpression(value) && value.questionDotToken === undefined
    && builtin(value.expression, "Symbol", at);
}

/**
 * A record `Object.freeze` made of an object literal, which a spread reads no getter of: the
 * literal is held where it is made, so a getter there is that `const`'s own finding.
 */
const frozenRecord: Accept = (value, at) => {
  const made = unwrap(value);
  return freezing(made, at) && ts.isObjectLiteralExpression(unwrap(made.arguments[0]!));
};

/** A key no coercion or prototype reads: a coercion hook, or the prototype's own slot. */
const HOOKS = new Set(["toString", "valueOf", "__proto__", "Symbol.toPrimitive"]);

/** The key of a computed name that is a primitive whose text the source does not show. */
const UNSEEN = "a key whose text the source does not show";

/**
 * The key a member's name makes, as text (`Symbol.x` for a well-known symbol, `Symbol()` for
 * one of the module's own; `UNSEEN` for a primitive whose text is not a literal's), if making
 * it runs no hook; else undefined.
 */
function key(name: ts.PropertyName, at: Module): string | undefined {
  if (!ts.isComputedPropertyName(name)) {
    return ts.isPrivateIdentifier(name) ? `#${name.text}` : name.text;
  }
  const value = unwrap(name.expression);
  if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) {
    return value.text;
  }
  if (ts.isPropertyAccessExpression(value) && value.questionDotToken === undefined
      && builtin(value.expression, "Symbol", at)) {
    return `Symbol.${value.name.text}`;
  }
  let text: string | undefined;
  const literal: Accept = (made, there) => {
    const inner = unwrap(made);
    if (ts.isStringLiteralLike(inner) || ts.isNumericLiteral(inner)) {
      text = inner.text;
      return true;
    }
    if (symbolCall(inner, there)) {
      text = "Symbol()";
      return true;
    }
    return false;
  };
  if (ts.isIdentifier(value) && named(at, value.text, new Set(), literal)) {
    return text;
  }
  return coercible(value, at, new Set()) ? UNSEEN : undefined;
}

/** Whether a regex's flags keep no state: no `g` or `y`, whose `lastIndex` a match moves. */
function stateless(flags: string): boolean {
  return !/[gy]/.test(flags);
}

/** How a value is read where it is made: whether making it runs no code and keeps no state. */
type Read = (node: ts.Expression, at: Module) => boolean;

const allowed: Read = () => true;
const refused: Read = () => false;

/** Whether `node` is a value its module may hold, made running no code (`EXPRESSIONS`). */
function held(node: ts.Expression, at: Module): boolean {
  return (EXPRESSIONS.get(node.kind) ?? refused)(node, at);
}

/** Whether `node` is a literal `Object.freeze` may hold: each part held, no spread of a list. */
function literal(node: ts.Expression, at: Module): boolean {
  const value = unwrap(node);
  if (ts.isArrayLiteralExpression(value)) {
    return value.elements.every((element) => held(element, at));
  }
  return ts.isObjectLiteralExpression(value)
    && value.properties.every((member) => memberFault(member, at) === null);
}

/**
 * Every kind an expression can be, each allowed, refused or read further. A name is read as
 * it is (no code runs); a function is made, not run.
 */
export const EXPRESSIONS: ReadonlyMap<ts.SyntaxKind, Read> = new Map<ts.SyntaxKind, Read>([
  [ts.SyntaxKind.NumericLiteral, allowed],
  [ts.SyntaxKind.BigIntLiteral, allowed],
  [ts.SyntaxKind.StringLiteral, allowed],
  [ts.SyntaxKind.NoSubstitutionTemplateLiteral, allowed],
  [ts.SyntaxKind.TrueKeyword, allowed],
  [ts.SyntaxKind.FalseKeyword, allowed],
  [ts.SyntaxKind.NullKeyword, allowed],
  [ts.SyntaxKind.Identifier, allowed],
  [ts.SyntaxKind.ArrowFunction, allowed],
  [ts.SyntaxKind.FunctionExpression, allowed],
  [ts.SyntaxKind.RegularExpressionLiteral,
   (node) => stateless(node.getText().slice(node.getText().lastIndexOf("/") + 1))],
  [ts.SyntaxKind.TemplateExpression, (node, at) => (node as ts.TemplateExpression)
    .templateSpans.every((span) => coercible(span.expression, at, new Set()))],
  [ts.SyntaxKind.ParenthesizedExpression, (node, at) => held(unwrap(node), at)],
  [ts.SyntaxKind.AsExpression, (node, at) => held(unwrap(node), at)],
  [ts.SyntaxKind.SatisfiesExpression, (node, at) => held(unwrap(node), at)],
  [ts.SyntaxKind.NonNullExpression, (node, at) => held(unwrap(node), at)],
  [ts.SyntaxKind.TypeAssertionExpression, (node, at) => held(unwrap(node), at)],
  [ts.SyntaxKind.PrefixUnaryExpression, (node, at) => {
    const { operator, operand } = node as ts.PrefixUnaryExpression;
    return operator === ts.SyntaxKind.ExclamationToken ? held(operand, at)
      : NUMERIC.has(operator) && coercible(operand, at, new Set());
  }],
  [ts.SyntaxKind.BinaryExpression, (node, at) => {
    const { left, operatorToken, right } = node as ts.BinaryExpression;
    return PLAIN.has(operatorToken.kind) ? held(left, at) && held(right, at)
      : COERCING.has(operatorToken.kind)
        && coercible(left, at, new Set()) && coercible(right, at, new Set());
  }],
  // `Object.freeze` of a literal, and `Symbol` of a primitive description: a unique key that
  // holds nothing.
  [ts.SyntaxKind.CallExpression, (node, at) => {
    const call = node as ts.CallExpression;
    return (freezing(call, at) && literal(call.arguments[0]!, at))
      || (symbolCall(call, at) && call.arguments.length <= 1
          && call.arguments.every((argument) => coercible(argument, at, new Set())));
  }],
  // A regex built from text, as a literal one is: its source a primitive, never another
  // regex (whose flags it would copy), and literal flags without `g` or `y`.
  [ts.SyntaxKind.NewExpression, (node, at) => {
    const made = node as ts.NewExpression;
    const [source, flags, ...rest] = made.arguments ?? [];
    return builtin(made.expression, "RegExp", at) && source !== undefined
      && rest.length === 0 && coercible(source, at, new Set())
      && (flags === undefined || (ts.isStringLiteralLike(flags) && stateless(flags.text)));
  }],
  [ts.SyntaxKind.ArrayLiteralExpression, refused],
  [ts.SyntaxKind.ObjectLiteralExpression, refused],
  // A member read of a frozen record (or a module imported whole), read back to a primitive:
  // no getter is there to run, and a record or list it holds is never copied out.
  [ts.SyntaxKind.PropertyAccessExpression, (node, at) => primitive(node, at, new Set())],
  [ts.SyntaxKind.ElementAccessExpression, (node, at) => primitive(node, at, new Set())],
  [ts.SyntaxKind.TaggedTemplateExpression, refused],
  [ts.SyntaxKind.DeleteExpression, refused],
  [ts.SyntaxKind.TypeOfExpression, refused],
  [ts.SyntaxKind.VoidExpression, refused],
  [ts.SyntaxKind.AwaitExpression, refused],
  [ts.SyntaxKind.PostfixUnaryExpression, refused],
  [ts.SyntaxKind.ConditionalExpression, refused],
  [ts.SyntaxKind.YieldExpression, refused],
  [ts.SyntaxKind.SpreadElement, refused],
  [ts.SyntaxKind.ClassExpression, refused],
  [ts.SyntaxKind.OmittedExpression, refused],
  [ts.SyntaxKind.ExpressionWithTypeArguments, refused],
  [ts.SyntaxKind.MetaProperty, refused],
  [ts.SyntaxKind.SyntheticExpression, refused],
  [ts.SyntaxKind.ThisKeyword, refused],
  [ts.SyntaxKind.SuperKeyword, refused],
  [ts.SyntaxKind.ImportKeyword, refused],
  [ts.SyntaxKind.PrivateIdentifier, refused],
  [ts.SyntaxKind.JsxText, refused],
  [ts.SyntaxKind.JsxTextAllWhiteSpaces, refused],
  [ts.SyntaxKind.JsxElement, refused],
  [ts.SyntaxKind.JsxSelfClosingElement, refused],
  [ts.SyntaxKind.JsxOpeningElement, refused],
  [ts.SyntaxKind.JsxClosingElement, refused],
  [ts.SyntaxKind.JsxFragment, refused],
  [ts.SyntaxKind.JsxOpeningFragment, refused],
  [ts.SyntaxKind.JsxClosingFragment, refused],
  [ts.SyntaxKind.JsxAttribute, refused],
  [ts.SyntaxKind.JsxAttributes, refused],
  [ts.SyntaxKind.JsxSpreadAttribute, refused],
  [ts.SyntaxKind.JsxExpression, refused],
  [ts.SyntaxKind.JsxNamespacedName, refused],
]);

/** What is wrong with a member of an object literal or a class, or null when nothing is. */
type Member = (member: ts.Node, at: Module) => string | null;

function statics(member: ts.Node): boolean {
  return ts.canHaveModifiers(member)
    && (ts.getModifiers(member) ?? []).some((m) => m.kind === ts.SyntaxKind.StaticKeyword);
}

/**
 * What is wrong with a member's name: a key not known from the source, or a hook on what may
 * be made a primitive or read for its prototype (an object literal's member, a class's static).
 */
function nameFault(member: ts.ClassElement | ts.ObjectLiteralElementLike,
                   at: Module): string | null {
  if (member.name === undefined) {
    return null;
  }
  const made = key(member.name, at);
  if (made === undefined) {
    return "a computed key that is not a primitive or a symbol, made running code";
  }
  const exposed = ts.isObjectLiteralExpression(member.parent) || statics(member);
  // A key whose text the source does not show may be a hook's: it may hold only a primitive,
  // which no coercion calls.
  if (made === UNSEEN) {
    return !exposed || (ts.isPropertyAssignment(member)
                        && primitive(member.initializer, at, new Set()))
      ? null : "a computed key that may name a hook, on what is not a primitive";
  }
  return HOOKS.has(made) && exposed ? `${made}, a hook a coercion or the prototype runs` : null;
}

const plainMember: Member = (member, at) =>
  nameFault(member as ts.ClassElement | ts.ObjectLiteralElementLike, at);

/**
 * Every kind a member of an object literal or a class can be (TypeScript's
 * `parseObjectLiteralElement` and `parseClassElement`), each allowed, refused or read further.
 */
export const MEMBERS: ReadonlyMap<ts.SyntaxKind, Member> = new Map<ts.SyntaxKind, Member>([
  [ts.SyntaxKind.PropertyAssignment, (member, at) => {
    const property = member as ts.PropertyAssignment;
    return nameFault(property, at)
      ?? (held(property.initializer, at) ? null : "holds a value made at load or one that changes");
  }],
  [ts.SyntaxKind.ShorthandPropertyAssignment, (member, at) =>
    (member as ts.ShorthandPropertyAssignment).objectAssignmentInitializer === undefined
      ? nameFault(member as ts.ShorthandPropertyAssignment, at) : "a default that runs at load"],
  [ts.SyntaxKind.SpreadAssignment, (member, at) => {
    const spread = unwrap((member as ts.SpreadAssignment).expression);
    return ts.isIdentifier(spread) && named(at, spread.text, new Set(), frozenRecord) ? null
      : "spreads what is not a record frozen from a literal, whose getters would run";
  }],
  [ts.SyntaxKind.MethodDeclaration, plainMember],
  [ts.SyntaxKind.GetAccessor, (member, at) => ts.isObjectLiteralExpression(member.parent)
    ? "a getter, which runs when the record is read" : plainMember(member, at)],
  [ts.SyntaxKind.SetAccessor, (member, at) => ts.isObjectLiteralExpression(member.parent)
    ? "a setter, which runs when the record is written" : plainMember(member, at)],
  [ts.SyntaxKind.PropertyDeclaration, (member, at) => {
    const property = member as ts.PropertyDeclaration;
    const fault = plainMember(property, at);
    if (fault !== null || !statics(property)) {
      return fault;
    }
    const readonly = (ts.getModifiers(property) ?? [])
      .some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword);
    return readonly && (property.initializer === undefined || held(property.initializer, at))
      ? null : "shared mutable state";
  }],
  [ts.SyntaxKind.Constructor, () => null],
  [ts.SyntaxKind.IndexSignature, () => null],
  [ts.SyntaxKind.SemicolonClassElement, () => null],
  [ts.SyntaxKind.ClassStaticBlockDeclaration, () => "a static block runs at load"],
  [ts.SyntaxKind.MissingDeclaration, () => "a member that does not parse"],
]);

function memberFault(member: ts.Node, at: Module): string | null {
  return (MEMBERS.get(member.kind) ?? (() => "a member no table names"))(member, at);
}

/** Whether a decorator sits anywhere in `node` but inside a body, where it runs at load. */
function decorated(node: ts.Node): boolean {
  return ts.isDecorator(node) || (!ts.isBlock(node) && ts.forEachChild(node, decorated) === true);
}

/** How a top-level statement is read: each finding it has, reported. */
type Check = (statement: ts.Statement, at: Module,
              report: (node: ts.Node, symbol: string, what: string) => void) => void;

const declares: Check = () => undefined;
const runs: Check = (statement, _at, report) =>
  report(statement, "", "a top-level statement runs at load");

/**
 * Every kind a statement can be, each allowed, refused or read further. An import or an
 * export runs no code here: what the module it names runs at load is that module's own rule's
 * (or `side-effects.test.ts`'s, for one outside every `src/`).
 */
export const STATEMENTS: ReadonlyMap<ts.SyntaxKind, Check> = new Map<ts.SyntaxKind, Check>([
  [ts.SyntaxKind.EmptyStatement, declares],
  [ts.SyntaxKind.FunctionDeclaration, declares],
  [ts.SyntaxKind.InterfaceDeclaration, declares],
  [ts.SyntaxKind.TypeAliasDeclaration, declares],
  [ts.SyntaxKind.ImportDeclaration, declares],
  [ts.SyntaxKind.ExportDeclaration, declares],
  [ts.SyntaxKind.NamespaceExportDeclaration, declares],
  [ts.SyntaxKind.VariableStatement, (statement, at, report) => {
    const list = (statement as ts.VariableStatement).declarationList;
    if ((list.flags & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const) {
      report(statement, list.declarations.map((each) => each.name.getText(at.file)).join(","),
             "a module-level binding that is not const");
      return;
    }
    for (const declaration of list.declarations) {
      const name = declaration.name.getText(at.file);
      if (!ts.isIdentifier(declaration.name)) {
        report(declaration, name, `${name} destructures at load, reading what it takes apart`);
      } else if (declaration.initializer !== undefined && !held(declaration.initializer, at)) {
        report(declaration, name, `${name} holds a value made at load or one that changes`);
      }
    }
  }],
  [ts.SyntaxKind.ClassDeclaration, (statement, at, report) => {
    const declared = statement as ts.ClassDeclaration;
    const owner = declared.name?.text ?? "default";
    if (decorated(declared)) {
      report(declared, owner, "a decorator runs at load");
    }
    const base = declared.heritageClauses
      ?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
    if (base !== undefined && !ts.isIdentifier(base)) {
      report(base, owner, `${owner} extends what runs at load to make`);
    }
    for (const member of declared.members) {
      const fault = memberFault(member, at);
      if (fault !== null) {
        const name = member.name?.getText(at.file) ?? (ts.isClassStaticBlockDeclaration(member)
          ? "static" : "");
        report(member, `${owner}.${name}`, `${owner}.${name}: ${fault}`);
      }
    }
  }],
  [ts.SyntaxKind.EnumDeclaration, (statement, at, report) => {
    const declared = statement as ts.EnumDeclaration;
    if (!(ts.getModifiers(declared) ?? []).some((m) => m.kind === ts.SyntaxKind.ConstKeyword)) {
      report(declared, declared.name.text,
             "an enum is a mutable object; use a const enum or a union");
    }
    for (const member of declared.members) {
      if (member.initializer !== undefined && !primitive(member.initializer, at, new Set())) {
        report(member, `${declared.name.text}.${member.name.getText(at.file)}`,
               "an enum member made at load");
      }
    }
  }],
  [ts.SyntaxKind.ExportAssignment, (statement, at, report) => {
    if (!held((statement as ts.ExportAssignment).expression, at)) {
      report(statement, "default", "the default export is made at load or changes");
    }
  }],
  [ts.SyntaxKind.Block, runs],
  [ts.SyntaxKind.ExpressionStatement, runs],
  [ts.SyntaxKind.IfStatement, runs],
  [ts.SyntaxKind.DoStatement, runs],
  [ts.SyntaxKind.WhileStatement, runs],
  [ts.SyntaxKind.ForStatement, runs],
  [ts.SyntaxKind.ForInStatement, runs],
  [ts.SyntaxKind.ForOfStatement, runs],
  [ts.SyntaxKind.ContinueStatement, runs],
  [ts.SyntaxKind.BreakStatement, runs],
  [ts.SyntaxKind.ReturnStatement, runs],
  [ts.SyntaxKind.WithStatement, runs],
  [ts.SyntaxKind.SwitchStatement, runs],
  [ts.SyntaxKind.LabeledStatement, runs],
  [ts.SyntaxKind.ThrowStatement, runs],
  [ts.SyntaxKind.TryStatement, runs],
  [ts.SyntaxKind.DebuggerStatement, runs],
  // A namespace runs its body at load; `import x = require(...)` loads a module the way an
  // import does not, and `import x = N.y` reads a member.
  [ts.SyntaxKind.ModuleDeclaration, runs],
  [ts.SyntaxKind.ImportEqualsDeclaration, runs],
  [ts.SyntaxKind.MissingDeclaration, runs],
  // The parts of a statement, never one at top level.
  [ts.SyntaxKind.VariableDeclaration, runs],
  [ts.SyntaxKind.VariableDeclarationList, runs],
  [ts.SyntaxKind.ModuleBlock, runs],
  [ts.SyntaxKind.CaseBlock, runs],
  [ts.SyntaxKind.ImportClause, runs],
  [ts.SyntaxKind.NamespaceImport, runs],
  [ts.SyntaxKind.NamedImports, runs],
  [ts.SyntaxKind.ImportSpecifier, runs],
  [ts.SyntaxKind.NamedExports, runs],
  [ts.SyntaxKind.NamespaceExport, runs],
  [ts.SyntaxKind.ExportSpecifier, runs],
]);

/** The isolate's global object, by each name a Worker can reach it. */
const GLOBALS = new Set(["globalThis", "self", "global"]);

/**
 * The built-in globals every owner's code shares in an isolate. Reading them and calling
 * their methods is allowed; writing a member of one, or naming one as a value an alias
 * could write through, is a write to the global object.
 */
const BUILTINS = new Set([
  "Array", "ArrayBuffer", "Atomics", "BigInt", "Boolean", "DataView", "Date", "Error",
  "Function", "Intl", "JSON", "Map", "Math", "Number", "Object", "Promise", "Proxy", "Reflect",
  "RegExp", "Set", "String", "Symbol", "TextDecoder", "TextEncoder", "URL", "URLSearchParams",
  "Uint8Array", "WeakMap", "WeakRef", "WeakSet", "WebAssembly", "caches", "console", "crypto",
  "fetch", "navigator", "performance", "scheduler", "structuredClone", "Headers", "Request",
  "Response",
]);

/** The built-in calls that change their first argument. */
const MUTATORS = new Set([
  "Object.assign", "Object.defineProperty", "Object.defineProperties", "Object.setPrototypeOf",
  "Object.freeze", "Object.seal", "Object.preventExtensions", "Reflect.set",
  "Reflect.defineProperty", "Reflect.deleteProperty", "Reflect.setPrototypeOf",
  "Reflect.preventExtensions",
]);

function wrapper(node: ts.Node): node is ts.Expression & { expression: ts.Expression } {
  return ts.isParenthesizedExpression(node) || ts.isAsExpression(node)
    || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
    || ts.isTypeAssertionExpression(node);
}

function inType(node: ts.Node): boolean {
  for (let up = node.parent; up !== undefined && !ts.isStatement(up); up = up.parent) {
    if (ts.isTypeNode(up)) {
      return true;
    }
  }
  return false;
}

/** Whether `node` is written by an assignment, directly or as a destructuring target. */
function assigned(node: ts.Node): boolean {
  let up = node.parent;
  while (ts.isPropertyAssignment(up) || ts.isShorthandPropertyAssignment(up)
         || ts.isObjectLiteralExpression(up) || ts.isArrayLiteralExpression(up)
         || ts.isSpreadElement(up) || ts.isSpreadAssignment(up) || wrapper(up)) {
    up = up.parent;
  }
  if (ts.isBinaryExpression(up) && up.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && up.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
    return node.pos >= up.left.pos && node.end <= up.left.end;
  }
  return (ts.isForOfStatement(up) || ts.isForInStatement(up)) && up.initializer === node;
}

/** The member chain `node` heads (`Math.x.y`), through any parentheses or casts. */
function chainTop(node: ts.Node): ts.Node {
  let top = node;
  while (((ts.isPropertyAccessExpression(top.parent) || ts.isElementAccessExpression(top.parent))
          && top.parent.expression === top) || wrapper(top.parent)) {
    top = top.parent;
  }
  return top;
}

/** The identifier a member chain is rooted at (`Object` for `Object.prototype.x`). */
function chainRoot(node: ts.Expression): ts.Identifier | undefined {
  let current: ts.Expression = node;
  for (;;) {
    if (wrapper(current) || ts.isPropertyAccessExpression(current)
        || ts.isElementAccessExpression(current)) {
      current = current.expression;
    } else {
      return ts.isIdentifier(current) ? current : undefined;
    }
  }
}

/** How the chain `top` is written: an assignment, `++` or `--`, or `delete`; else null. */
function writeOf(top: ts.Node): string | null {
  const up = top.parent;
  if (assigned(top)) {
    return "an assignment";
  }
  if ((ts.isPrefixUnaryExpression(up) || ts.isPostfixUnaryExpression(up))
      && (up.operator === ts.SyntaxKind.PlusPlusToken
          || up.operator === ts.SyntaxKind.MinusMinusToken)) {
    return "an update";
  }
  return ts.isDeleteExpression(up) ? "a delete" : null;
}

/** Whether a bare built-in is used only as itself: called, extended, tested or typed. */
function usedInPlace(node: ts.Node): boolean {
  const up = node.parent;
  return ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.expression === node)
    || ((ts.isCallExpression(up) || ts.isNewExpression(up))
        && (up.arguments ?? []).some((argument) => argument === node))
    || (ts.isExpressionWithTypeArguments(up) && ts.isHeritageClause(up.parent))
    || (ts.isBinaryExpression(up) && up.right === node
        && up.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword)
    || ts.isTypeOfExpression(up);
}

/**
 * Each write through the global object anywhere in `file`: an assignment, `++`, `--`
 * or `delete` on a member chain rooted at `globalThis`, `self` or `global`; a call
 * through such a chain or handed one; and the global object named as a value, which
 * would let an alias write through it. Reading a member is allowed. A built-in global
 * counts the same for a write to a member, a call that changes it, and a bare built-in
 * named as a value; calling its methods is allowed.
 */
function globalWrites(file: ts.SourceFile,
                      report: (node: ts.Node, symbol: string, what: string) => void) {
  const visit = (node: ts.Node): void => {
    const global = ts.isIdentifier(node) && GLOBALS.has(node.text);
    const builtin = ts.isIdentifier(node) && BUILTINS.has(node.text);
    if ((global || builtin) && !inType(node)) {
      const parent = node.parent;
      const named = "name" in parent && (parent as { name?: ts.Node }).name === node
        && !ts.isShorthandPropertyAssignment(parent);
      if (!named && !(ts.isPropertyAccessExpression(parent) && parent.name === node)) {
        const top = chainTop(node);
        const up = top.parent;
        const what = `writes through ${(node as ts.Identifier).text}`;
        const write = writeOf(top);
        const symbol = top.getText(file).replace(/\s/g, "");
        if (write !== null) {
          report(top, symbol, `${what}: ${write}`);
        } else if (builtin) {
          if (top === node && !usedInPlace(node)) {
            report(top, symbol, `${what}: named as a value`);
          }
        } else if ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.expression === top) {
          report(top, symbol, `${what}: a call`);
        } else if ((ts.isCallExpression(up) || ts.isNewExpression(up))
                   && (up.arguments ?? []).some((argument) => argument === top)) {
          report(top, symbol, `${what}: handed to a call`);
        } else if (top === node && !ts.isTypeOfExpression(up)) {
          report(top, symbol, `${what}: named as a value`);
        }
      }
    }
    if (ts.isCallExpression(node) && MUTATORS.has(node.expression.getText(file).replace(/\s/g, ""))
        && node.arguments[0] !== undefined) {
      const root = chainRoot(node.arguments[0]);
      if (root !== undefined && BUILTINS.has(root.text)) {
        report(node, node.arguments[0].getText(file).replace(/\s/g, ""),
               `writes through ${root.text}: a call that changes it`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
}

/** Each place the module `at` keeps module-level state or runs code at load. */
function findings(at: Module): Finding[] {
  const found: Finding[] = [];
  const report = (node: ts.Node, symbol: string, what: string) => {
    found.push({ line: at.file.getLineAndCharacterOfPosition(node.getStart(at.file)).line + 1,
                 symbol, what });
  };
  globalWrites(at.file, report);
  for (const statement of at.file.statements) {
    const declared = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? [])
      .some((m) => m.kind === ts.SyntaxKind.DeclareKeyword);
    if (!declared) {
      (STATEMENTS.get(statement.kind) ?? runs)(statement, at, report);
    }
  }
  return found;
}

/** Each place `source` keeps module-level state or runs code at load, as `file:line: what`. */
export function moduleState(fileName: string, source: string): string[] {
  return findings(modules(new Map([[fileName, source]]))(fileName)!)
    .map(({ line, what }) => `${fileName}:${line}: ${what}`);
}

/**
 * Every finding in `sources` (by path from `platform/`) that no exemption of its own file
 * covers, as `file:line: what`, and every exemption that covers no finding.
 */
export function unexempted(sources: ReadonlyMap<string, string>,
                           exemptions: readonly Exemption[]): string[] {
  const used = new Set<Exemption>();
  const module = modules(sources);
  const problems = [...sources.keys()].flatMap((path) => findings(module(path)!)
    .filter((found) => {
      const exempt = exemptions.find((each) => each.file === path
                                                && each.symbol === found.symbol);
      if (exempt !== undefined) {
        used.add(exempt);
      }
      return exempt === undefined;
    }).map(({ line, what }) => `${path}:${line}: ${what}`));
  return [...problems, ...exemptions.filter((each) => !used.has(each))
    .map((each) => `${each.file} exempts ${each.symbol}, which keeps no module state: ` +
                   "delete the exemption")];
}
