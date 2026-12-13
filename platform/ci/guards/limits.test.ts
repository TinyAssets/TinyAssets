/**
 * The limits guard (Fact 15; the founder's call 11 of 2026-11-21: "every cap in code is tied
 * to `limits-audit.md` by a guard"): every number Worker and runner source names is a row of
 * the audit, its value stated there, or listed in the audit as no cap, of one of its "Not
 * listed" kinds. The audit is the one list (`openspec/changes/clean-sheet-platform/
 * limits-audit.md`); this guard keeps none of its own.
 *
 * - **The findings** are every module constant whose value is a number, each class's
 *   `static readonly` field (`MoveTable.KEPT`), and every number field of a module record
 *   (`EGRESS_LIMITS.open`) or element of a list (`READS.0`), nested records and lists too, in
 *   each Worker project's `src/` and the two runners (`sandbox/runner/`, `desktop/runner/`),
 *   their tests aside, as the vendor-name guard reads; each key of a Worker config's
 *   `limits`; and every number in the JSON records (`sources/records/*.json`,
 *   `contract/*.json`), by its key path (`jsonFindings`). A value is worked out from the
 *   syntax tree: literals, arithmetic, `Math`'s rounding and bounds, and other constants,
 *   imports followed. One whose initializer spells a
 *   number literal the guard cannot work out (`cond ? 7 : 9`, `NAMES.length * 3`) is a finding
 *   too, of no value: it fails until it is listed as no cap or written so the guard can. A
 *   constant or field that only renames another (`archiveBytes: SEGMENT_MIN_BYTES`) is that
 *   one's: tied or listed where that one is, and a row naming it names that one too. A number
 *   spelled only as a literal in a call, a comparison or a parameter's default
 *   (`text(max = 1024)`) is no finding: the guard reads none of them, mostly shapes, statuses
 *   and ids, so a cap among them is the reviewer's to find until it is named
 *   (`limits-guard.md`, Owed, `untangle/limits-literals`).
 * - **A row** of the audit's tables (a line of six cells) ties what its Where cell names: each
 *   code span that is a path sets the file for the names after it (`{a,b}` expanded, each name
 *   then for each file in turn), and each name is resolved in that file, through its imports
 *   to where it is defined; in a JSON file, a name is a key path at any depth, holding each
 *   number under it (`max_body_bytes`, each kind's). A name of a record ties each of its
 *   number fields. Each tied number, in the Where cell's order, is the next figure the row's
 *   Value cell states after the last one matched, or that same figure again (`Figures`); a
 *   figure in parentheses is an aside, skipped, so "16 slots of 4 MiB" never ties a 4. A name
 *   of a constant or static whose number the guard cannot work out fails (`Number("9")`); a
 *   name that is no constant must still be in its file (a method a row names), or the row is
 *   stale. Its Class
 *   cell is one of the audit's classes (the bullets of its first list, Fact 15's kinds and no
 *   rate limit), or `none (owed to ...)` naming, in backticks, the branch that owes its fix,
 *   which an unticked owed line in `docs/decisions/` names (`owedBranches`).
 * - **The Summary**: each `- **class**: N` bullet under the audit's "## Summary" counts the
 *   rows of its class (an owed class's as "none (owed)"), and its total every row.
 * - **No cap**: the audit's "Not caps" table lists, by file, each number that bounds nothing a
 *   user does, under one of the "Not listed" kinds (a bullet starting `**kind**:`). A record's
 *   name there covers its fields, those added later too, but those that only rename a
 *   constant, which are its; so a record is listed by name only where every field it may hold
 *   is of its kind (a table of codes), and its fields by name otherwise.
 *
 * A finding neither tied nor listed fails, naming its file, line and value; so does a row or an
 * entry that names nothing in source, a value not its row's next figure, a class the audit does
 * not define, an owed branch no owed line names, a Summary count the rows do not hold, and a
 * number both tied and listed.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname, join, posix } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { configFiles, KINDS, parse, treeFiles, workerSources } from "../kit/sources";
import { PLATFORM, REPO } from "../paths";
import { parseWrangler } from "../wrangler";

const AUDIT_PATH = "openspec/changes/clean-sheet-platform/limits-audit.md";

/** A file's text by its path from `platform/`, or null where there is none. */
type Read = (file: string) => string | null;

/**
 * One number source names: where, by what name, and its value, or null where the guard cannot
 * work out the number its initializer holds (`cond ? 7 : 9`, `NAMES.length * 3`).
 */
interface Finding {
  readonly file: string;
  readonly name: string;
  readonly value: number | null;
  readonly line: number;
  /** Where the constant it only renames is defined (`archiveBytes: SEGMENT_MIN_BYTES`). */
  readonly of?: readonly [string, string] | undefined;
}

/** What the guard reads of one module: its constants, its imports and every name in it. */
interface Module {
  readonly source: ts.SourceFile;
  /** Each module constant, and each class's `static readonly` field as `Class.field`. */
  readonly constants: ReadonlyMap<string, ts.Expression>;
  /** Each class declared at the module's top. */
  readonly classes: ReadonlySet<string>;
  /** Each imported or re-exported name, by its local name: the module and its own name. */
  readonly imports: ReadonlyMap<string, readonly [string, string]>;
  /** Every identifier, private name and string in it: what a row may name that is no number. */
  readonly names: ReadonlySet<string>;
}

/** `expression` without the wrappers that change no value (`as`, `!`, `Object.freeze`). */
function bare(expression: ts.Expression): ts.Expression {
  let at = expression;
  while (ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isParenthesizedExpression(at)
         || ts.isNonNullExpression(at) || ts.isTypeAssertionExpression(at)) {
    at = at.expression;
  }
  if (ts.isCallExpression(at) && at.expression.getText() === "Object.freeze"
      && at.arguments.length === 1) {
    return bare(at.arguments[0]!);
  }
  return at;
}

/** `Math`'s functions a constant may take a value through. */
const MATH: Readonly<Record<string, (...values: number[]) => number>> = Object.freeze({
  floor: Math.floor, ceil: Math.ceil, round: Math.round, trunc: Math.trunc, min: Math.min,
  max: Math.max,
});

/** The modules `read` holds, parsed once each, and the values of their constants. */
class Modules {
  readonly #read: Read;
  readonly #parsed = new Map<string, Module | null>();

  constructor(read: Read) {
    this.#read = read;
  }

  /** The text at `file`, by its path from `platform/`, or null where there is none. */
  text(file: string): string | null {
    return this.#read(file);
  }

  /** The module at `file`, by its path from `platform/`, or null where there is none. */
  module(file: string): Module | null {
    if (!this.#parsed.has(file)) {
      const text = extname(file) in KINDS ? this.#read(file) : null;
      this.#parsed.set(file, text === null ? null : this.#parse(file, text));
    }
    return this.#parsed.get(file)!;
  }

  #parse(file: string, text: string): Module {
    const source = parse(file, text);
    const constants = new Map<string, ts.Expression>();
    const imports = new Map<string, readonly [string, string]>();
    const classes = new Set<string>();
    for (const statement of source.statements) {
      if (ts.isClassDeclaration(statement) && statement.name !== undefined) {
        classes.add(statement.name.text);
        for (const member of statement.members) {
          const flags = ts.getCombinedModifierFlags(member);
          if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)
              && member.initializer !== undefined && (flags & ts.ModifierFlags.Static) !== 0
              && (flags & ts.ModifierFlags.Readonly) !== 0) {
            constants.set(`${statement.name.text}.${member.name.text}`, member.initializer);
          }
        }
      }
      if (ts.isVariableStatement(statement)
          && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0) {
        for (const each of statement.declarationList.declarations) {
          if (ts.isIdentifier(each.name) && each.initializer !== undefined) {
            constants.set(each.name.text, each.initializer);
          }
        }
      }
      const from = (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))
        && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)
        ? this.#resolve(file, statement.moduleSpecifier.text) : null;
      const named = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings
        : ts.isExportDeclaration(statement) ? statement.exportClause : undefined;
      if (from !== null && named !== undefined
          && (ts.isNamedImports(named) || ts.isNamedExports(named))) {
        for (const element of named.elements) {
          imports.set(element.name.text, [from, (element.propertyName ?? element.name).text]);
        }
      }
    }
    const names = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node) || ts.isStringLiteral(node)) {
        names.add(node.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return { source, constants, classes, imports, names };
  }

  /** The module a relative specifier in `file` names, or null for a package's. */
  #resolve(file: string, specifier: string): string | null {
    if (!specifier.startsWith(".")) {
      return null;
    }
    const base = posix.normalize(posix.join(posix.dirname(file), specifier));
    return [base, base.replace(/\.js$/, ".ts"), `${base}.ts`, `${base}/index.ts`]
      .find((each) => extname(each) in KINDS && this.#read(each) !== null) ?? null;
  }

  /** Where `name` (`X`, or a class's static `K.f`), as `file` sees it, is defined. */
  defined(file: string, name: string): readonly [string, ts.Expression] | null {
    const [head, ...rest] = name.split(".");
    const origin = this.origin(file, head!);
    const own = origin === null ? undefined : [origin[1], ...rest].join(".");
    const initializer = own === undefined ? undefined
      : this.module(origin![0])!.constants.get(own);
    return initializer === undefined ? null : [origin![0], initializer];
  }

  /** Where `name`, a constant or a class, as `file` sees it, is defined: its module and name. */
  origin(file: string, name: string, depth = 0): readonly [string, string] | null {
    const module = depth > 32 ? null : this.module(file);
    if (module === null || module.constants.has(name) || module.classes.has(name)) {
      return module === null ? null : [file, name];
    }
    const imported = module.imports.get(name);
    return imported === undefined ? null : this.origin(imported[0], imported[1], depth + 1);
  }

  /** The constant `expression` in `file` only renames (`SEGMENT_MIN_BYTES`, `SLICE.ms`). */
  renames(file: string, expression: ts.Expression): readonly [string, string] | undefined {
    const at = bare(expression);
    const [head, field] = ts.isIdentifier(at) ? [at.text, null]
      : ts.isPropertyAccessExpression(at) && ts.isIdentifier(at.expression)
        && at.expression.text !== "Number" ? [at.expression.text, at.name.text] : [null, null];
    const origin = head === null ? null : this.origin(file, head);
    return origin === null ? undefined
      : [origin[0], field === null ? origin[1] : `${origin[1]}.${field}`];
  }

  /** The number `expression` in `file` is, or undefined where it is none the guard can read. */
  value(file: string, expression: ts.Expression, depth = 0): number | undefined {
    const at = bare(expression);
    if (depth > 64) {
      return undefined;
    }
    if (ts.isNumericLiteral(at)) {
      return Number(at.text.replaceAll("_", ""));
    }
    if (ts.isPrefixUnaryExpression(at)) {
      const operand = this.value(file, at.operand, depth + 1);
      return operand === undefined ? undefined
        : at.operator === ts.SyntaxKind.MinusToken ? -operand
        : at.operator === ts.SyntaxKind.PlusToken ? operand : undefined;
    }
    if (ts.isBinaryExpression(at)) {
      const left = this.value(file, at.left, depth + 1);
      const right = this.value(file, at.right, depth + 1);
      return left === undefined || right === undefined ? undefined
        : arithmetic(at.operatorToken.kind, left, right);
    }
    if (ts.isIdentifier(at)) {
      const found = this.defined(file, at.text);
      return found === null ? undefined : this.value(found[0], found[1], depth + 1);
    }
    if (ts.isPropertyAccessExpression(at) && ts.isIdentifier(at.expression)) {
      if (at.expression.text === "Number" && at.name.text === "MAX_SAFE_INTEGER") {
        return Number.MAX_SAFE_INTEGER;
      }
      const own = this.defined(file, `${at.expression.text}.${at.name.text}`);
      if (own !== null) {
        return this.value(own[0], own[1], depth + 1);
      }
      const found = this.defined(file, at.expression.text);
      const field = found === null ? undefined : fieldsOf(found[1]).get(at.name.text);
      return field === undefined ? undefined : this.value(found![0], field, depth + 1);
    }
    if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)
        && ts.isIdentifier(at.expression.expression) && at.expression.expression.text === "Math"
        && Object.hasOwn(MATH, at.expression.name.text)) {
      const values = at.arguments.map((each) => this.value(file, each, depth + 1));
      return values.every((each) => each !== undefined)
        ? MATH[at.expression.name.text]!(...values) : undefined;
    }
    return undefined;
  }
}

function arithmetic(operator: ts.SyntaxKind, left: number, right: number): number | undefined {
  switch (operator) {
    case ts.SyntaxKind.PlusToken: return left + right;
    case ts.SyntaxKind.MinusToken: return left - right;
    case ts.SyntaxKind.AsteriskToken: return left * right;
    case ts.SyntaxKind.SlashToken: return left / right;
    case ts.SyntaxKind.PercentToken: return left % right;
    case ts.SyntaxKind.AsteriskAsteriskToken: return left ** right;
    default: return undefined;
  }
}

/** A record's fields by name (`{ open: 16_000 }`), or none where `initializer` is no record. */
function fieldsOf(initializer: ts.Expression): Map<string, ts.Expression> {
  const record = bare(initializer);
  if (!ts.isObjectLiteralExpression(record)) {
    return new Map();
  }
  return new Map(record.properties.flatMap((property) =>
    ts.isPropertyAssignment(property)
      && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      ? [[property.name.text, property.initializer] as const] : []));
}

/** Every number `files` name as module constants or module records' fields, in file order. */
function sourceFindings(files: readonly string[], modules: Modules): Finding[] {
  return [...files].sort().flatMap((file) => {
    const module = modules.module(file)!;
    const line = (node: ts.Node) =>
      module.source.getLineAndCharacterOfPosition(node.getStart(module.source)).line + 1;
    /**
     * `expression`'s findings as `name`: its number; else each field of a record or element of
     * a list, by `name.field` or `name.0`; else null where it holds a number literal unread.
     */
    const walk = (name: string, expression: ts.Expression): Finding[] => {
      const value = modules.value(file, expression);
      const at = bare(expression);
      if (value !== undefined) {
        return [{ file, name, value, line: line(expression),
                  of: modules.renames(file, expression) }];
      }
      if (ts.isObjectLiteralExpression(at) && fieldsOf(at).size > 0) {
        return [...fieldsOf(at)].flatMap(([field, each]) => walk(`${name}.${field}`, each));
      }
      if (ts.isArrayLiteralExpression(at) && !at.elements.some(ts.isSpreadElement)) {
        return at.elements.flatMap((each, i) => walk(`${name}.${i}`, each));
      }
      return numbered(expression) ? [{ file, name, value: null, line: line(expression) }] : [];
    };
    return [...module.constants].flatMap(([name, initializer]) => walk(name, initializer));
  });
}

/** Whether `expression` is a value that is plainly no number: null, a boolean, a string. */
function plain(expression: ts.Expression): boolean {
  const at = bare(expression);
  return at.kind === ts.SyntaxKind.NullKeyword || at.kind === ts.SyntaxKind.TrueKeyword
    || at.kind === ts.SyntaxKind.FalseKeyword || ts.isStringLiteral(at)
    || ts.isNoSubstitutionTemplateLiteral(at) || ts.isRegularExpressionLiteral(at)
    || (ts.isIdentifier(at) && at.text === "undefined");
}

/** The calls that make a number of a string (`Number("9")`, `parseInt("9")`). */
const PARSES: ReadonlySet<string> = new Set(["Number", "parseInt", "parseFloat",
                                             "Number.parseInt", "Number.parseFloat"]);

/**
 * Whether `expression` spells a number literal, or makes one of a string literal
 * (`Number("9")`), in no function it holds.
 */
function numbered(expression: ts.Node): boolean {
  if (ts.isFunctionLike(expression) || ts.isClassExpression(expression)) {
    return false;
  }
  if (ts.isCallExpression(expression) && PARSES.has(expression.expression.getText())
      && expression.arguments.some((each) => ts.isStringLiteralLike(bare(each)))) {
    return true;
  }
  return ts.isNumericLiteral(expression) || ts.forEachChild(expression, numbered) === true;
}

/** `path` with each `{a,b}` expanded, in order (`sources/records/{codex,gemini}.json`). */
function expand(path: string): string[] {
  const braces = /\{([^{}]*)\}/.exec(path);
  return braces === null ? [path] : braces[1]!.split(",").flatMap((each) =>
    expand(path.slice(0, braces.index) + each + path.slice(braces.index + braces[0].length)));
}

/**
 * Each number under the key path `name` in a JSON document, at any depth
 * (`max_body_bytes`, each kind's), by its whole path (`kinds.0.push.max_body_bytes`); null
 * where no key path is `name`.
 */
function jsonNumbers(document: unknown, name: string): (readonly [string, number])[] | null {
  const want = name.split(".");
  const found: (readonly [string, number])[] = [];
  let named = false;
  const under = (value: unknown, path: readonly string[]): void => {
    if (typeof value === "number") {
      found.push([path.join("."), value]);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, each] of Object.entries(value)) {
        under(each, [...path, key]);
      }
    }
  };
  const walk = (value: unknown, path: readonly string[]): void => {
    if (path.length >= want.length && want.every((part, i) =>
      part === path[path.length - want.length + i])) {
      named = true;
      under(value, path);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, each] of Object.entries(value)) {
        walk(each, [...path, key]);
      }
    }
  };
  walk(document, []);
  return named ? found : null;
}

/**
 * Every number in each JSON record (`sources/records/*.json`, `contract/*.json`), by its key
 * path (`cli.definition.instructions.max_bytes`), at the line of its last key (each key found
 * on from the one before it).
 */
function jsonFindings(records: ReadonlyMap<string, string>): Finding[] {
  return [...records].flatMap(([file, text]) => {
    const lines = text.split("\n");
    const found: Finding[] = [];
    const walk = (value: unknown, path: readonly string[]): void => {
      if (typeof value === "number") {
        const line = path.filter((part) => !/^\d+$/.test(part)).reduce((from, part) => {
          const next = lines.findIndex((each, i) => i >= from && each.includes(`"${part}"`));
          return next < 0 ? from : next;
        }, 0) + 1;
        found.push({ file, name: path.join("."), value, line });
      } else if (typeof value === "object" && value !== null) {
        for (const [part, each] of Object.entries(value)) {
          walk(each, [...path, part]);
        }
      }
    };
    walk(JSON.parse(text), []);
    return found;
  });
}

/** Each key of each config's `limits`, by the config's path from `platform/`. */
function configFindings(configs: ReadonlyMap<string, string>): Finding[] {
  return [...configs].flatMap(([file, text]) => {
    const limits = parseWrangler(text, file)["limits"];
    const line = text.split("\n").findIndex((each) => /"?limits"?\s*[:=]/.test(each)) + 1;
    return typeof limits === "object" && limits !== null
      ? Object.entries(limits).map(([key, value]) => {
        if (typeof value !== "number") {
          throw new Error(`${file}: limits.${key} is no number: ${JSON.stringify(value)}`);
        }
        return { file, name: `limits.${key}`, value, line };
      }) : [];
  });
}

/** One row of the audit's tables: its line, its Where cell's names and its Value cell. */
interface Row {
  readonly line: number;
  readonly value: string;
  /** Its Class cell. */
  readonly cls: string;
  /** Each name with the file named before it. */
  readonly names: readonly (readonly [string, string])[];
  /** Each constant-like name with no file before it. */
  readonly loose: readonly string[];
}

/** One entry of the "Not caps" table: a file, the names in it that are no cap, and why. */
interface NotCap {
  readonly line: number;
  readonly file: string;
  readonly names: readonly string[];
  readonly kind: string;
}

interface Audit {
  readonly rows: readonly Row[];
  readonly notCaps: readonly NotCap[];
  /** The classes: each bullet of the audit's first list, `**class**:` (Fact 15's kinds). */
  readonly classes: ReadonlySet<string>;
  /** The "Not listed" kinds: each bullet under the line `Not listed` that starts `**kind**:`. */
  readonly kinds: ReadonlySet<string>;
  /** The Summary's count of each class and of all (`total`), by its line. */
  readonly summary: ReadonlyMap<string, readonly [number, number]>;
  /** The Summary's heading, by its line. */
  readonly summaryLine: number;
}

/** A class or kind bullet: `- **technical ceiling**: ...`. */
const BULLET = /^- \*\*([a-z][a-z ]*)\*\*/;

/** A row's class when what it holds is no Fact 15 kind yet: the branch that fixes it. */
const OWED_CLASS = /^none \(owed to `((?:untangle|fix|process)\/[\w./-]+)`\)$/;

/** A code span that is a path: a file a row's names are in. */
const PATH = /^[\w.{},-]+(?:\/[\w.{},-]+)*\.(?:[cm]?[jt]sx?|jsonc?|toml|py|md)$/;
/** A code span that names a constant, a record's field, a method or a config key. */
const NAME = /^#?[A-Za-z_]\w*(?:\.\w+)*$/;
const spans = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((each) => each[1]!);

/** The audit's rows, its "Not caps" entries and its "Not listed" kinds, as its text holds them. */
function readAudit(text: string): Audit {
  const lines = text.split("\n");
  const rows: Row[] = [];
  const notCaps: NotCap[] = [];
  let section = "";
  lines.forEach((line, i) => {
    section = /^## /.test(line) ? line.slice(3).trim() : section;
    if (!line.startsWith("| ") || !line.endsWith(" |") || /^\| (?:Where|File) \|/.test(line)) {
      return;
    }
    const cells = line.slice(2, -2).split(" | ");
    if (section === "Not caps" && cells.length === 3) {
      const [file, names, kind] = cells as [string, string, string];
      notCaps.push({ line: i + 1, file: spans(file).join(" "), names: spans(names),
                     kind: kind.trim() });
    } else if (cells.length === 6) {
      const names: (readonly [string, string])[] = [];
      const loose: string[] = [];
      let files: readonly string[] = [];
      for (const span of spans(cells[0]!)) {
        if (PATH.test(span)) {
          files = expand(span);
        } else if (NAME.test(span) && files.length > 0) {
          names.push(...files.map((file) => [file, span] as const));
        } else if (/^[A-Z][A-Z0-9_]*(?:\.\w+)?$/.test(span)) {
          loose.push(span);
        }
      }
      rows.push({ line: i + 1, value: cells[1]!, cls: cells[4]!, names, loose });
    }
  });
  const start = lines.findIndex((line) => line.startsWith("Not listed"));
  const end = lines.findIndex((line, i) => i > start && line.trim() === "");
  const kinds = new Set(start < 0 ? [] : lines.slice(start + 1, end < 0 ? undefined : end)
    .flatMap((line) => /^- \*\*([a-z]+)\*\*: /.exec(line)?.[1] ?? []));
  const first = lines.findIndex((line) => BULLET.test(line));
  const last = lines.findIndex((line, i) => i > first && line.trim() === "");
  const classes = new Set(first < 0 ? [] : lines.slice(first, last < 0 ? undefined : last)
    .flatMap((line) => BULLET.exec(line)?.[1] ?? []));
  const summary = new Map<string, readonly [number, number]>();
  const top = lines.indexOf("## Summary");
  for (let i = top + 1; top >= 0 && i < lines.length && !lines[i]!.startsWith("## "); i++) {
    const bullet = /^- \*\*(.+)\*\*: (\d+)$/.exec(lines[i]!);
    if (bullet !== null) {
      summary.set(bullet[1]!, [i + 1, Number(bullet[2])]);
    }
  }
  return { rows, notCaps, classes, kinds, summary, summaryLine: top + 1 };
}

/** A number as the audit writes it: grouped (`16,000`) or plain, at a number's edges. */
function written(value: number): string {
  const forms = Number.isInteger(value) ? [value]
    : [value, Math.round(value * 100) / 100, Math.round(value * 10) / 10];
  const texts = forms.flatMap((each) => [each.toLocaleString("en-US", {
    maximumFractionDigits: 6 }), String(each)]);
  return `(?<![\\w.,])(?:${[...new Set(texts)].map((each) => each.replace(/[.$]/g, "\\$&"))
    .join("|")})(?![.,]?\\d)`;
}

/** Whether `value` is whole or exact to a hundredth, a form the audit states as it is. */
const exact = (value: number): boolean =>
  Number.isFinite(value) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/**
 * The unit of `name`'s value, in ms, by its last part: seconds (`_S`, `...S`, a JSON key's
 * `_s` or `s`), milliseconds (`_MS`, `...Ms`, `_ms`, `ms`), days, or none.
 */
function unitOf(name: string): number | null {
  const last = name.split(".").at(-1)!;
  return /^(?:ms|.*(?:_MS|[a-z]Ms|_ms))$/.test(last) ? 1
    : /^(?:s|.*(?:_S|[a-z]S|_s))$/.test(last) ? 1_000
    : /(?:_DAYS|[a-z]Days|_days)$/.test(last) ? 86_400_000 : null;
}

/** Each unit of time the audit writes, in whole ms (a value converts exactly), and its spelling. */
const TIMES: readonly (readonly [number, string])[] = [
  [1, "ms"], [1_000, "(?:s|seconds?)"], [60_000, "(?:minutes?|min)"], [3_600_000, "hours?"],
  [86_400_000, "days?"], [604_800_000, "weeks?"],
];

/** Each binary unit, and its prefix as the audit writes it (`KiB`, `Ki units`). */
const BINARY: readonly (readonly [number, string])[] = [
  [2 ** 10, "Ki"], [2 ** 20, "Mi"], [2 ** 30, "Gi"], [2 ** 40, "Ti"], [2 ** 50, "Pi"],
];

/**
 * Where each figure `cell` states starts: a digit at a number's start, outside parentheses,
 * whose figures are the cell's asides, which the matcher skips (`16 slots of 4 MiB` has two,
 * `40,000 MiB (10,000 chunks)` one).
 */
function figures(cell: string): number[] {
  const starts: number[] = [];
  let depth = 0;
  [...cell].forEach((char, i) => {
    depth = char === "(" ? depth + 1 : char === ")" ? Math.max(0, depth - 1) : depth;
    if (depth === 0 && /\d/.test(char) && (i === 0 || !/[\w.,]/.test(cell[i - 1]!))) {
      starts.push(i);
    }
  });
  return starts;
}

/**
 * Where the figure at `at` in `cell` ends, if it states `value`, `name`'s, or -1: a time
 * (`_S`, `_MS`, `_DAYS`, `...S`, `...Ms`, a JSON key's `_s` or `s`) in any unit it is exact in
 * (`86,400 s`, `24 hours`); any other number grouped or plain, or in any binary unit it is
 * exact in (`4 MiB`, `1.5 MiB`, `256 Ki units`). A fraction may be rounded to a hundredth.
 */
function statedAt(name: string, value: number, cell: string, at: number): number {
  const unit = unitOf(name);
  const close = (each: number) => exact(each) || !Number.isInteger(value);
  const forms = unit !== null
    ? TIMES.flatMap(([ms, spelled]) => {
      const each = value * unit / ms;
      return close(each) ? [`${written(each)}\\s*${spelled}\\b`] : [];
    })
    : [written(value), ...BINARY.flatMap(([bytes, prefix]) => {
      const each = value / bytes;
      return (each >= 1 || !Number.isInteger(value)) && close(each)
        ? [`${written(each)}\\s*${prefix}B?\\b`] : [];
    })];
  return Math.max(-1, ...forms.map((form) => {
    const pattern = new RegExp(form, "y");
    pattern.lastIndex = at;
    const match = pattern.exec(cell);
    return match === null ? -1 : at + match[0].length;
  }));
}

/** Whether `cell`'s first figure states `value`, `name`'s (`statedAt`). */
function states(name: string, value: number, cell: string): boolean {
  const first = figures(cell)[0];
  return first !== undefined && statedAt(name, value, cell, first) >= 0;
}

/**
 * The figures of one row's Value cell, taken in the Where cell's order: each tied number is
 * the next figure the cell states after the last one taken, or that same figure again (a
 * constant and its copy in another unit, `EGRESS_DEADLINE_S` and `_MS`); never a later one,
 * so a figure the cell states for another reason cannot stand in for it.
 */
class Figures {
  readonly #cell: string;
  readonly #starts: readonly number[];
  #last: readonly [number, number] | null = null;

  constructor(cell: string) {
    this.#cell = cell;
    this.#starts = figures(cell);
  }

  /**
   * Whether `value`, `name`'s, is the next figure, or else the last one again to the same end
   * (`30 s` for both `_S` and `_MS`, never `16` of `16 KiB`); taken if so.
   */
  take(name: string, value: number): boolean {
    const next = this.#starts.find((each) => each >= (this.#last?.[1] ?? 0));
    const end = next === undefined ? -1 : statedAt(name, value, this.#cell, next);
    if (end >= 0) {
      this.#last = [next!, end];
      return true;
    }
    return this.#last !== null
      && statedAt(name, value, this.#cell, this.#last[0]) === this.#last[1];
  }
}

/** Why a tied number fails its row's Value cell. */
const NOT_NEXT = "which is not the next figure the row's Value cell states (its asides in " +
  "parentheses skipped), in the Where cell's order";

/**
 * Every way `findings` and `audit` disagree, `modules` resolving what the rows name, and each
 * owed class's branch held to `owed`, the branches unticked owed lines name.
 */
function problems(found: readonly Finding[], audit: Audit, modules: Modules,
                  configs: ReadonlySet<string>, owed: ReadonlySet<string>): string[] {
  const at = (line: number) => `${AUDIT_PATH}:${line}`;
  const key = (file: string, name: string) => `${file}\n${name}`;
  const byKey = new Map(found.map((each) => [key(each.file, each.name), each]));
  const sources = new Set(found.map((each) => each.file));
  const read = new Map<string, Finding[]>();
  /** The numbers of a module the guard does not hold (`deploy/`), which a row may name. */
  const outside = (file: string): Finding[] => {
    if (!read.has(file)) {
      read.set(file, modules.module(file) === null ? [] : sourceFindings([file], modules));
    }
    return read.get(file)!;
  };
  const tied = new Map<string, number>();
  const out: string[] = [];
  /** The constants `each` renames, in turn (`maxRequest: CARD_REQUEST_MAX`). */
  const renamed = (each: Finding, depth = 0): Finding[] => {
    const next = each.of === undefined || depth > 32 ? undefined : byKey.get(key(...each.of));
    return next === undefined ? [] : [next, ...renamed(next, depth + 1)];
  };
  /**
   * What `name` in `file` resolves to: the findings it names, from where they are defined, and
   * each constant one of them only renames; for a record's name `listing`, its fields but those
   * that only rename, which are their constants' (`REFUSALS`' `retryAfterS: ..._RETRY_S`).
   */
  const resolve = (file: string, name: string, listing = false): Finding[] => {
    const head = name.split(".")[0]!;
    const home = configs.has(file) ? file : modules.defined(file, head)?.[0] ?? file;
    const known = sources.has(home) || configs.has(home) ? found : outside(home);
    const one = known.find((each) => each.file === home && each.name === name);
    const hits = one !== undefined ? [one]
      : known.filter((each) => each.file === home && each.name.startsWith(`${name}.`)
                     && !(listing && each.of !== undefined));
    return hits.flatMap((each) => [each, ...renamed(each)]);
  };
  for (const row of audit.rows) {
    const taken = new Figures(row.value);
    out.push(...row.loose.map((name) => `${at(row.line)}: names ${name} before any file`));
    for (const [file, name] of row.names) {
      const script = extname(file) in KINDS;
      if (extname(file) === ".json") {
        const text = modules.text(file);
        const numbers = text === null ? null : jsonNumbers(JSON.parse(text), name);
        if (text === null) {
          out.push(`${at(row.line)}: ${file} is no file`);
        } else if (numbers === null) {
          out.push(`${at(row.line)}: ${file} names no ${name}: correct or delete the row`);
        }
        for (const [path, value] of numbers ?? []) {
          tied.set(key(file, path), row.line);
          if (!taken.take(path, value)) {
            out.push(`${at(row.line)}: ${file} ${path} is ${value}, ${NOT_NEXT}: "${row.value}"`);
          }
        }
        continue;
      }
      if (!script && !configs.has(file)) {
        continue;
      }
      if (script && modules.module(file) === null) {
        out.push(`${at(row.line)}: ${file} is no file`);
        continue;
      }
      const hits = resolve(file, name);
      const [head, ...rest] = name.split(".");
      const record = configs.has(file) ? null : modules.defined(file, head!);
      const own = configs.has(file) ? null : modules.defined(file, name);
      const field = record === null || rest.length !== 1 ? undefined
        : fieldsOf(record[1]).get(rest[0]!);
      const constant = (own !== null && !plain(own[1]))
        || (field !== undefined && !plain(field));
      if (hits.length === 0 && constant) {
        out.push(`${at(row.line)}: ${file} ${name}: cannot work out its number`);
      } else if (hits.length === 0
                 && (configs.has(file) || !modules.module(file)!.names.has(rest.at(-1) ?? head!))) {
        out.push(`${at(row.line)}: ${file} names no ${name}: correct or delete the row`);
      }
      for (const hit of hits) {
        tied.set(key(hit.file, hit.name), row.line);
        if (hit.value === null) {
          out.push(`${at(row.line)}: ${hit.file} ${hit.name}: cannot work out its number`);
        } else if (!taken.take(hit.name, hit.value)) {
          out.push(`${at(row.line)}: ${hit.file} ${hit.name} is ${hit.value}, ${NOT_NEXT}: ` +
                   `"${row.value}"`);
        }
      }
    }
    const branch = OWED_CLASS.exec(row.cls)?.[1];
    if (!audit.classes.has(row.cls) && branch === undefined) {
      out.push(`${at(row.line)}: the class "${row.cls}" is none of the audit's classes ` +
               `(${[...audit.classes].join(", ")}), nor "none (owed to \`<branch>\`)"`);
    } else if (branch !== undefined && !owed.has(branch)) {
      out.push(`${at(row.line)}: ${branch} is owed by no unticked owed line: give it one, or ` +
               "class the row");
    }
  }
  const counts = new Map<string, number>([["total", audit.rows.length]]);
  for (const row of audit.rows) {
    const cls = OWED_CLASS.test(row.cls) ? "none (owed)" : row.cls;
    counts.set(cls, (counts.get(cls) ?? 0) + 1);
  }
  for (const cls of audit.summary.size === 0 ? []
    : new Set([...counts.keys(), ...audit.summary.keys()])) {
    if (counts.get(cls) !== audit.summary.get(cls)?.[1]) {
      out.push(`${at(audit.summary.get(cls)?.[0] ?? audit.summaryLine)}: the Summary counts ` +
               `${cls} ` +
               `${audit.summary.get(cls)?.[1] ?? "nowhere"}, and the rows hold ` +
               `${counts.get(cls) ?? 0}`);
    }
  }
  const listed = new Set<string>();
  for (const entry of audit.notCaps) {
    if (!audit.kinds.has(entry.kind)) {
      out.push(`${at(entry.line)}: "${entry.kind}" is none of the "Not listed" kinds ` +
               `(${[...audit.kinds].join(", ")})`);
    }
    for (const name of entry.names) {
      const text = extname(entry.file) === ".json" ? modules.text(entry.file) : null;
      const numbers = text === null ? null : jsonNumbers(JSON.parse(text), name);
      const hits = text === null ? resolve(entry.file, name, true)
        : (numbers ?? []).map(([path, value]) => ({ file: entry.file, name: path, value,
                                                     line: 0 }));
      if (hits.length === 0) {
        out.push(`${at(entry.line)}: ${entry.file} ${name} is no number in source: delete it`);
      }
      for (const hit of hits) {
        const row = tied.get(key(hit.file, hit.name));
        if (row !== undefined) {
          out.push(`${at(entry.line)}: ${hit.file} ${hit.name} is a cap (line ${row}) and ` +
                   "no cap: one or the other");
        }
        listed.add(key(hit.file, hit.name));
      }
    }
  }
  /** Whether `each` is tied or listed, or only renames a constant that is. */
  const settled = (each: Finding | undefined, depth = 0): boolean =>
    each !== undefined && depth < 32 && (tied.has(key(each.file, each.name))
      || listed.has(key(each.file, each.name))
      || (each.of !== undefined && settled(byKey.get(key(...each.of)), depth + 1)));
  for (const each of found) {
    if (!settled(each)) {
      out.push(each.value === null
        ? `platform/${each.file}:${each.line}: ${each.name} holds a number the guard cannot ` +
          "work out: write it so it can, or list it under its \"Not listed\" kind"
        : `platform/${each.file}:${each.line}: ${each.name} is ${each.value}, in no row ` +
          "of the limits audit and not listed as no cap: give it its row, class and " +
          "reason, or list it under its \"Not listed\" kind");
    }
  }
  return out;
}

/** Every Worker's and runner's source but its tests, by path from `platform/`. */
function sources(): Map<string, string> {
  const runners = [...treeFiles(["platform/sandbox/runner", "platform/desktop/runner"])]
    .filter(([path]) => extname(path) in KINDS
                        && !/(?:^|\/)test\/|\.test\.[cm]?[jt]sx?$/.test(path))
    .map(([path, text]) => [path.replace(/^platform\//, ""), text] as const);
  return new Map([...workerSources(), ...runners]);
}

/** Each Worker config, by its path from `platform/`. */
function configs(): Map<string, string> {
  return new Map(configFiles(PLATFORM)
    .map((path) => [path, readFileSync(join(PLATFORM, path), "utf8")] as const));
}

/** Each JSON record the guard reads, by its path from `platform/`. */
function records(): Map<string, string> {
  return new Map([...treeFiles(["platform/sources/records", "platform/contract"])]
    .filter(([path]) => /^platform\/(?:sources\/records|contract)\/[^/]+\.json$/.test(path)
                        && !path.endsWith("/package.json"))
    .map(([path, text]) => [path.replace(/^platform\//, ""), text] as const));
}

/**
 * The branches each unticked owed line of a decision file names (`review_checks.py`
 * `owed_items`: a `- [ ]` item with its wrapped lines).
 */
function owedBranches(decisions: Iterable<string>): Set<string> {
  const branches = new Set<string>();
  for (const text of decisions) {
    let open: number | null = null;
    for (const line of text.split("\n")) {
      const item = /^(\s*)[-*+]\s+\[([ xX])\]\s+/.exec(line);
      const indent = line.length - line.trimStart().length;
      open = item !== null ? (item[2] === " " ? item[1]!.length : null)
        : open !== null && line.trim() !== "" && indent > open
          && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) ? open : null;
      for (const each of open === null ? [] : line.matchAll(
        /`((?:untangle|fix|process)\/[\w./-]+)`/g)) {
        branches.add(each[1]!);
      }
    }
  }
  return branches;
}

/**
 * The guard over `files`, `configText`, the JSON `json` and the audit's `text`, reading
 * others by `read`, each owed class's branch held to `owed`.
 */
function check(files: ReadonlyMap<string, string>, configText: ReadonlyMap<string, string>,
               text: string, read: Read = () => null,
               json: ReadonlyMap<string, string> = new Map(),
               owed: ReadonlySet<string> = new Set()): string[] {
  const modules = new Modules((file) => files.get(file) ?? json.get(file) ?? read(file));
  const found = [...sourceFindings([...files.keys()], modules), ...configFindings(configText),
                 ...jsonFindings(json)];
  return problems(found, readAudit(text), modules, new Set(configText.keys()), owed);
}

const fromDisk: Read = (file) => {
  const path = join(PLATFORM, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

describe("the limits guard", () => {
  it("ties every number in Worker and runner source to limits-audit.md, as a cap or no cap",
     () => {
    const decisions = [...treeFiles(["docs/decisions"])]
      .filter(([path]) => path.endsWith(".md")).map(([, text]) => text);
    expect(check(sources(), configs(), readFileSync(join(REPO, AUDIT_PATH), "utf8"), fromDisk,
                 records(), owedBranches(decisions))).toEqual([]);
  });

  it("reads the Workers' and both runners' sources, no test, the configs' limits and the " +
     "JSON records", () => {
    const files = [...sources().keys()];
    for (const each of ["owner/src/", "gateway/src/", "contract/src/", "doors/src/",
                        "sandbox/runner/", "desktop/runner/"]) {
      expect(files.some((file) => file.startsWith(each)), each).toBe(true);
    }
    expect(files.filter((file) => /\.test\.|\/test\//.test(file))).toEqual([]);
    expect(configFindings(configs()).map((each) => `${each.file} ${each.name}`))
      .toEqual(expect.arrayContaining(["codemode/wrangler.jsonc limits.cpu_ms",
                                       "owner/wrangler.jsonc limits.subrequests"]));
    expect(jsonFindings(records()).map((each) => `${each.file} ${each.name}`))
      .toEqual(expect.arrayContaining([
        "sources/records/codex.json cli.definition.instructions.max_bytes",
        "contract/wake-kinds.json kinds.0.push.max_body_bytes"]));
    expect([...records().keys()].filter((file) => file.endsWith("package.json"))).toEqual([]);
  });

  it("works out each constant's value: arithmetic, Math, records, lists, a class's static, " +
     "and imports followed; a number it cannot work out is null", () => {
    const files = new Map([
      ["contract/src/a.ts", [
        "export const UNIT = 4 * 1024 ** 2;",
        "export const LIMITS = Object.freeze({ most: 2 * UNIT, name: \"x\",",
        "                                      wait: Math.min(5, 9) });",
        "export { LATER as SOON } from \"./b\";",
      ].join("\n")],
      ["contract/src/b.ts", "export const LATER = 1_000 - 1;"],
      ["owner/src/c.ts", [
        "import { LIMITS, SOON, UNIT } from \"../../contract/src/a\";",
        "const HALF = UNIT / 2; const MOST = LIMITS.most + SOON; const NAME = \"z\";",
        "const CODES = { ok: 0, no: -3 } as const; const OF = Number.MAX_SAFE_INTEGER;",
        "function local() { const INNER = 5; return INNER; }",
        "class Q { static readonly MOST = 3; static TOLD = 4; } const PAIR = [1, -2];",
        "const ODD = Math.random() > 0.5 ? 1 : 2; const SAID = Number(\"9\");",
      ].join("\n")],
    ]);
    const modules = new Modules((file) => files.get(file) ?? null);
    expect(sourceFindings([...files.keys()], modules).map((each) =>
      `${each.file} ${each.name} ${each.value}`)).toEqual([
      "contract/src/a.ts UNIT 4194304",
      "contract/src/a.ts LIMITS.most 8388608",
      "contract/src/a.ts LIMITS.wait 5",
      "contract/src/b.ts LATER 999",
      "owner/src/c.ts HALF 2097152",
      "owner/src/c.ts MOST 8389607",
      "owner/src/c.ts CODES.ok 0",
      "owner/src/c.ts CODES.no -3",
      "owner/src/c.ts OF 9007199254740991",
      "owner/src/c.ts Q.MOST 3",
      "owner/src/c.ts PAIR.0 1",
      "owner/src/c.ts PAIR.1 -2",
      "owner/src/c.ts ODD null",
      "owner/src/c.ts SAID null",
    ]);
  });

  it("reads a value as the audit states it: grouped or plain, binary units, any exact time",
     () => {
    const yes: readonly (readonly [string, number, string])[] = [
      ["OPEN", 16_000, "16,000"], ["ROWS", 1_000, "1000 rows"], ["BYTES", 4 * 2 ** 20, "4 MiB"],
      ["IMAGE_MAX", 1.5 * 2 ** 20, "1.5 MiB"], ["TAIL_UNITS", 4 * 2 ** 20, "4 Mi UTF-16 units"],
      ["TTL_S", 86_400, "86,400 s"], ["TTL_S", 86_400, "a day: 1 day"],
      ["DEADLINE_MS", 86_400_000, "24 hours"], ["KEEP_DAYS", 30, "30 days"],
      ["LIMITS.flowTtlS", 600, "600 s"], ["LIMITS.leaseMs", 60_000, "60 s"],
      ["COST", 2.25, "2.25 a byte"], ["RATE", 186_413.51, "about 0.18 MiB/s"],
      ["MOST", 2 ** 31 - 1, "2,147,483,647 ms"], ["NONE_S", 0, "0 s"],
      ["events.rotation_grace_s", 300, "300 s"], ["cli.login.expires.s", 600, "10 minutes"],
      ["events.default_ttl_ms", 86_400_000, "1 day"],
    ];
    expect(yes.filter(([name, value, cell]) => !states(name, value, cell))).toEqual([]);
    const no: readonly (readonly [string, number, string])[] = [
      ["OPEN", 16_000, "16,001"], ["OPEN", 16, "16,000"], ["OPEN", 96, "4,096"],
      ["BYTES", 40_000 * 2 ** 20, "40 GiB"], ["TTL_S", 30, "30 minutes"],
      ["TTL_S", 30, "30"], ["DEADLINE_MS", 1_000, "1,000 s"], ["COUNT", 3, "3.5"],
      ["SLOTS", 4, "16 slots of 4 MiB"], ["PARTS", 64, "4,096 (64 GiB)"],
    ];
    expect(no.filter(([name, value, cell]) => states(name, value, cell))).toEqual([]);
  });

  const files = new Map([
    ["owner/src/a.ts", [
      "export const OPEN = 16_000; const TICKET_S = 30; const RETRY_S = 60;",
      "const CODES = { ok: 0, no: 3 }; const ADDED = 64; export const SPARE = 9;",
      "export class A { static readonly MOST = 5; fitted() { return OPEN; } " +
        "#kept() { return 0; } }",
    ].join("\n")],
    ["owner/src/b.ts", [
      "import { ADDED, OPEN, SPARE } from \"./a\"; const GONE_LATER = 1;",
      "const ALSO = { open: OPEN }; const MORE = ADDED;",
      "const LIMIT = { most: SPARE };",
    ].join("\n")],
  ]);
  const config = new Map([["owner/wrangler.jsonc", "{ \"limits\": { \"subrequests\": 1000 } }"]]);
  const audit = (rows: readonly string[], notCaps: readonly string[],
                 summary: readonly string[]) => [
    "- **tier**: a class, no kind.", "", "Not listed:", "- **timing**: internal timings.",
    "- **protocol**: codes.", "",
    "| Where | Value | Bounds | A user hits | Class | Reason |", "|---|---|---|---|---|---|",
    ...rows, "", "## Not caps", "", "| File | Not caps | Kind |", "|---|---|---|", ...notCaps,
    "", "## Summary", "", ...summary,
  ].join("\n");
  /** JSON records a row may name: each kind's `max_s`, at any depth. */
  const json = new Map([
    ["owner/a.json", JSON.stringify({ kinds: [{ push: { max_s: 10 } }, { push: { max_s: 20 } }],
                                      name: "x" })],
    ["owner/b.json", JSON.stringify({ push: { max_s: 30 } })],
  ]);
  const readJson: Read = (file) => json.get(file) ?? null;
  const row = (where: string, value: string, cls = "tier") =>
    `| ${where} | ${value} | x | x | ${cls} | x |`;

  it("passes each number tied by its row as the Value cell's next figure (asides in " +
     "parentheses skipped) or listed as no cap, a method a row names, a row naming a constant " +
     "through the file that imports it, a class's static, an owed class with its owed line, " +
     "each JSON number by a braced path, what only renames one, and the Summary's counts", () => {
    const text = audit([
      row("`owner/src/b.ts` `OPEN`; `owner/src/a.ts` `fitted`, `#kept`", "16,000"),
      row("`owner/src/a.ts` `TICKET_S`, `ADDED`", "30 s (2 tries of 15 s); 64"),
      row("`owner/wrangler.jsonc` `limits.subrequests`", "1,000"),
      row("`owner/src/b.ts` `LIMIT`", "9"),
      row("`owner/src/a.ts` `A.MOST`", "5", "none (owed to `untangle/a-most`)"),
      row("`owner/{a,b}.json` `max_s`", "10 s, 20 s, 30 s"),
    ], ["| `owner/src/a.ts` | `RETRY_S` | timing |",
        "| `owner/src/a.ts` | `CODES` | protocol |",
        "| `owner/src/b.ts` | `GONE_LATER` | timing |"],
    ["- **tier**: 5", "- **none (owed)**: 1", "- **total**: 6"]);
    expect(check(files, config, text, readJson, json, new Set(["untangle/a-most"])))
      .toEqual([]);
  });

  it("fails a new number in no row, a changed value (renamed too), a value not the Value " +
     "cell's next figure (`16 slots of 4 MiB` for 4), a constant or static it cannot work out " +
     "(`Number(\"9\")` listed or not), a JSON key's number, tied or not, a row or entry naming " +
     "what left its file, a number both tied and listed, a class or kind the audit does not " +
     "define, a branch owed by no owed line, and a Summary count the rows do not hold", () => {
    const unread = new Map([...files, ["owner/src/c.ts", [
      "const PARSED = Number(\"9\"); const PICKED = Math.random() > 0.5 ? 7 : 9;",
      "const NAMES = [\"a\", \"b\"]; const WIDE = NAMES.length * 3; const FIRST_S = 5; " +
        "const THEN = 7;",
      "export class K { static readonly ODD = Number(\"4\"); static readonly FINE = 2; }",
      "export const MAX_X = parseInt(\"9\");",
      "const SLOTS = 4; const LATER = 3;",
    ].join("\n")]]);
    const text = audit([
      row("`owner/src/a.ts` `OPEN`, `TICKET_S`", "16,000; 60 s"),
      row("`owner/src/a.ts` `FLOW_S`", "600 s"),
      row("`owner/src/z.ts` `MOST`", "8"),
      row("`owner/wrangler.jsonc` `limits.cpu_ms`", "300,000 ms"),
      row("`RUNS_CEILING`", "1,000"),
      row("`owner/src/b.ts` `LIMIT`", "8"),
      row("`owner/src/c.ts` `PARSED`, `K.ODD`", "9; 4"),
      row("`owner/src/c.ts` `FIRST_S`, `THEN`", "7, then 5 s"),
      row("`owner/src/c.ts` `K.FINE`", "2", "x"),
      row("`owner/a.json` `max_s`", "20 s, 10 s"),
      row("`owner/a.json` `gone`", "1"),
      row("`owner/c.json` `x`", "1"),
      row("`owner/src/c.ts` `SLOTS`", "16 slots of 4 MiB"),
      row("`owner/src/c.ts` `LATER`", "3", "none (owed to `untangle/nobody`)"),
    ], ["| `owner/src/a.ts` | `RETRY_S`, `OPEN`, `DROPPED_S` | timing |",
        "| `owner/src/a.ts` | `CODES` | codes |"],
    ["- **tier**: 99", "- **total**: 14"]);
    const at = (line: number) => `${AUDIT_PATH}:${line}`;
    const untied = (where: string, name: string, value: number) =>
      `platform/${where}: ${name} is ${value}, in no row of the limits audit and not listed as ` +
      "no cap: give it its row, class and reason, or list it under its \"Not listed\" kind";
    const unworked = (where: string, name: string) =>
      `platform/${where}: ${name} holds a number the guard cannot work out: write it so it ` +
      "can, or list it under its \"Not listed\" kind";
    const order = "which is not the next figure the row's Value cell states (its asides in " +
      "parentheses skipped), in the Where cell's order";
    expect(check(unread, config, text, readJson, json)).toEqual([
      `${at(9)}: owner/src/a.ts TICKET_S is 30, ${order}: "16,000; 60 s"`,
      `${at(10)}: owner/src/a.ts names no FLOW_S: correct or delete the row`,
      `${at(11)}: owner/src/z.ts is no file`,
      `${at(12)}: owner/wrangler.jsonc names no limits.cpu_ms: correct or delete the row`,
      `${at(13)}: names RUNS_CEILING before any file`,
      `${at(14)}: owner/src/b.ts LIMIT.most is 9, ${order}: "8"`,
      `${at(14)}: owner/src/a.ts SPARE is 9, ${order}: "8"`,
      `${at(15)}: owner/src/c.ts PARSED: cannot work out its number`,
      `${at(15)}: owner/src/c.ts K.ODD: cannot work out its number`,
      `${at(16)}: owner/src/c.ts FIRST_S is 5, ${order}: "7, then 5 s"`,
      `${at(17)}: the class "x" is none of the audit's classes (tier), nor ` +
        "\"none (owed to `<branch>`)\"",
      `${at(18)}: owner/a.json kinds.0.push.max_s is 10, ${order}: "20 s, 10 s"`,
      `${at(19)}: owner/a.json names no gone: correct or delete the row`,
      `${at(20)}: owner/c.json is no file`,
      `${at(21)}: owner/src/c.ts SLOTS is 4, ${order}: "16 slots of 4 MiB"`,
      `${at(22)}: untangle/nobody is owed by no unticked owed line: give it one, or class ` +
        "the row",
      `${at(33)}: the Summary counts tier 99, and the rows hold 12`,
      `${at(31)}: the Summary counts x nowhere, and the rows hold 1`,
      `${at(31)}: the Summary counts none (owed) nowhere, and the rows hold 1`,
      `${at(28)}: owner/src/a.ts OPEN is a cap (line 9) and no cap: one or the other`,
      `${at(28)}: owner/src/a.ts DROPPED_S is no number in source: delete it`,
      `${at(29)}: "codes" is none of the "Not listed" kinds (timing, protocol)`,
      untied("owner/src/a.ts:2", "ADDED", 64),
      untied("owner/src/a.ts:3", "A.MOST", 5),
      untied("owner/src/b.ts:1", "GONE_LATER", 1),
      untied("owner/src/b.ts:2", "MORE", 64),
      unworked("owner/src/c.ts:1", "PICKED"),
      unworked("owner/src/c.ts:2", "WIDE"),
      unworked("owner/src/c.ts:4", "MAX_X"),
      untied("owner/wrangler.jsonc:1", "limits.subrequests", 1000),
      untied("owner/b.json:1", "push.max_s", 30),
    ]);
  });
});
