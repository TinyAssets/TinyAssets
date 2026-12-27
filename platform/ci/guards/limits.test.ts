/**
 * The limits guard (Fact 15; the founder's call 11 of 2026-11-21: "every cap in code is tied
 * to `limits-audit.md` by a guard"): every number Worker and runner source names, and every
 * number the control record holds, is a row of the audit, its value named there, or listed in
 * the audit as no cap, of one of its "Not
 * listed" kinds. The audit is the one list (`openspec/changes/clean-sheet-platform/
 * limits-audit.md`); this guard keeps none of its own.
 *
 * - **The findings** are every module constant whose value is a number, each class's
 *   `static readonly` field (`MoveTable.KEPT`), each const enum's member (`Width.Name`), and
 *   every number field of a module record
 *   (`EGRESS_LIMITS.open`) or element of a list (`READS.0`), nested records and lists too, in
 *   each Worker project's `src/` and the two runners (`sandbox/runner/`, `desktop/runner/`),
 *   their tests aside, as the vendor-name guard reads; each key of a Worker config's
 *   `limits`; and every number in the JSON the guard reads (`jsonFiles`: the sources' records,
 *   `contract/*.json`, the control record (`CONTROL_RECORD`, the tier's limits) and every JSON
 *   file one of those sources imports, lock files and migrations aside), by its key path
 *   (`jsonFindings`; `.` a number at a file's root). A
 *   value is worked out from the syntax tree: literals, arithmetic, `Math`'s rounding and
 *   bounds, and other constants, imports followed. One whose initializer spells a number
 *   literal the guard cannot work out (`cond ? 7 : 9`, `NAMES.length * 3`) is a finding too,
 *   of no value: it fails until it is listed as no cap or written so the guard can. A
 *   constant or field that only renames another (`archiveBytes: SEGMENT_MIN_BYTES`) is that
 *   one's: tied or listed where that one is, and a row naming it names that one too.
 * - **Literal caps** (`literalCaps`): a number spelled only as a literal is no finding above,
 *   but one that bounds a measure is a literal cap, and fails until it is named (a constant,
 *   which the audit then ties or lists) or its file is owed (`unnamedCaps`, `LITERALS`); a
 *   source file an owing line names that holds none fails as a stale excuse. It is one in a
 *   comparison with a measure (`name.length > 128`, `a.length + b.length > 4096`), a cut's end
 *   (`text.slice(0, 80)`), a clamp, a range quantifier (`/^[a-z]{1,128}$/`, or `RegExp` text
 *   joined by `+` or held in a constant), a query's `LIMIT` (`LIMIT 64`, or the value bound to
 *   its `LIMIT ?` or joined into it), a figure a query orders with a function's result or a
 *   subquery (`length(x) <= 4096`), or an argument
 *   or default of a parameter its function bounds by (`printable(v, 128)`, `cut(max = 1024)`),
 *   TypeScript's checker resolving each call. The net reads backwards from each place a value
 *   bounds: the value there is read down through what carries it (`carries`: `room - 1`,
 *   `wide ? max : 8`, `Math.floor(max / 2)`), and each name or field in it to its declaration
 *   as the checker resolves it, wherever that sits (`l.name`, `this.#caps[0]`, an import), to
 *   each value it holds (later `=`s and a method's additions too), its default, or a
 *   parameter's callers' arguments, a function's callers found through each value it is handed
 *   on as (`run(fn)`, `o.agentsAt(epoch, 4)`); by every key an index's type admits (`caps[i]`,
 *   `check[kind](v, 8)`), to what a call returns, and to each object's field a type's field is
 *   given (`{ max: 64 }` for `o: { max: number }`); a running value's step (`first += 2`); a
 *   declaration at a module's top is the audit's (`audits`). Never
 *   0 or 1, a hex, octal or binary spelling, an offset or a ratio
 *   of another value (`v.length - 3`), an equality, an exact quantifier, or a comparison with a
 *   code or a position
 *   (`limits-literals-guard.md`, its research; `limits-guard-bounds.md`;
 *   `limits-guard-text.md`). The migrations' SQL is `frozen-bounds`', which holds every number
 *   in it. It reads today's tree: the cutover's code edits are checked as the change that
 *   makes them.
 * - **A row** of the audit's tables (a line of six cells) ties what its Where cell names: each
 *   code span that is a path sets the file for the names after it (`{a,b}` expanded, each name
 *   then for each file in turn), and each name is resolved in that file, through its imports
 *   to where it is defined; in a JSON file, a name is a key path at any depth, holding each
 *   number under it (`max_body_bytes`, each kind's). A name of a record ties each of its
 *   number fields; a dotted name must name a field or static that is there. Only an undotted
 *   name that is no constant (a method a row names) passes by being in its file.
 * - **Named figures**: each tied number is named, in the row's Value cell, by a marker just
 *   before its figure (`<!--GATEWAY_POOL_SLOTS-->16 slots`, hidden where the audit is
 *   rendered), and the figure must read the number exactly (`expected`): grouped, in the unit
 *   it writes, ending at a non-digit; a time (`unitOf`, or the marker's `@minutes`) in a time
 *   unit and nothing else in one; a share (by its name, or `@%`) as a percentage, nothing else;
 *   rounded only where the marker says (`~2`). A marker may name more than one constant
 *   where each reads that same figure, and a name that is in two of the row's files is told
 *   apart by its file's name, a whole part of its path (`b.json:push.max_s`). No figure is
 *   searched for, so a figure the cell states for another reason never stands in for a
 *   constant, and a figure no marker names ties nothing. A constant or static whose number the
 *   guard cannot work out fails (`Number("9")`). Its Class cell is one of the audit's classes
 *   (the bullets of its first list, Fact 15's kinds and no rate limit), or `none (owed to ...)`
 *   naming, in backticks, the branch that owes its fix, which an unticked owed line in
 *   `docs/decisions/` names, in backticks or not (`owedBranches`).
 * - **Every row** ties a number (a constant, field or JSON key path the guard checks); or is
 *   owed, opening its Where cell `a literal, owed its name: ` (`LITERAL_HEAD`), each file the
 *   cell names named in backticks on an unticked owed line of a `LITERALS` branch; or
 *   declares its bound no number in our source, opening its Where cell `none in source
 *   (<kind>, <what>): `, a kind of `NONE_IN_SOURCE` with what it names, its Class cell the
 *   class the kind fixes where it fixes one (a vendor's bound is a `vendor limit`). A row that
 *   declares either but ties a number fails, and so does a declaration that does not read so.
 *   Each file a row names is a file, a literal's moved or deleted file too.
 * - **No cap**: the audit's "Not caps" table lists, by file, each number that bounds nothing a
 *   user does, under one of the "Not listed" kinds (a bullet starting `**kind**:`). A record's
 *   name there covers its fields, those added later too, but those that only rename a
 *   constant, which are its; so a record is listed by name only where every field it may hold
 *   is of its kind (a table of codes), and its fields by name otherwise.
 * - **The cutover**: the same check runs on the tree the cutover's manifest leaves, its deletes
 *   and edits made, the audit's anchored edit too, each moved file at its new path, and every
 *   source, config and the audit read through the kit's scoped move rule (`repointed`).
 * - **Spelled figures** (`spelledFigures`): no refusal's text in Worker and runner source (an
 *   error's, a `Refusal`'s, a `fail`'s, a function's it refuses through, any field's of an
 *   answer, an answer's of a refusing status (`plain(400, ...)`), or a constant's or a
 *   function's result one throws) spells, as a literal figure,
 *   the value of a constant its module defines or reads, directly or through a constant built
 *   from it (`LIMIT_VALUE`, a pattern of `LIMIT_VALUE_MAX`), a hyphenated unit after it too
 *   (`32-byte`), in its unit or none (`4 KiB` for 4,096, `30 days`, `80%`): a refusal's "1 to
 *   64" beside `LIMIT_VALUE_MAX` reads true only until the constant changes, so it is written
 *   `${LIMIT_VALUE_MAX}`. Not read (`limits-guard-text.md`): JSON, whose figures are citations
 *   and evidence, no refusal; and a constant only another module reads, whose figure matches a
 *   refusal's by coincidence as often as by copy.
 *
 * A finding neither tied nor listed fails, naming its file, line and value; so does a row or an
 * entry naming a constant, field or key its file does not hold, a tied number no marker names,
 * a named figure that does not read its number, a marker naming nothing tied or standing before
 * no figure, a class the audit does not define (a kind's of `NONE_IN_SOURCE` too), an owed
 * branch no owed line names, a number both tied and listed, a row naming a file that is none,
 * a declared kind's class not the row's, and a row that ties no number and declares neither an
 * owed literal nor a bound none in source. The audit keeps no count of its rows or names: each
 * would be a copy of the table the guard reads.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname, join, posix } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { applicable, applied, moves, repointed } from "../kit/cutover";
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

/**
 * The parameters an argument binds, in order: each but an explicit `this`, which a call
 * passes no argument for.
 */
function argued(fn: ts.SignatureDeclaration): readonly ts.ParameterDeclaration[] {
  return fn.parameters.filter((each) => !ts.isIdentifier(each.name) || each.name.text !== "this");
}

/** One kind of a `Solver`'s queries (`Solver.kind`). */
interface QueryKind {
  readonly name: string;
  readonly stratum: number;
  readonly none: unknown;
  readonly members: (answer: unknown) => readonly unknown[];
  readonly body: (key: unknown) => unknown;
}

/** One query: its kind and key, its answer so far and the members it holds, who read it. */
interface Query {
  readonly kind: QueryKind;
  readonly key: unknown;
  answer: unknown;
  readonly members: Set<string>;
  readonly readers: Set<Query>;
  queued: boolean;
}

/** A list answer's members: its elements. */
const elements = (answer: readonly unknown[]): readonly unknown[] => answer;

/** An answer found once: no member while it is unknown (`undefined`), else itself. */
const once = (answer: unknown): readonly unknown[] => answer === undefined ? [] : [answer];

/** A measure's members: one once it is true. */
const truth = (answer: boolean): readonly unknown[] => answer ? [answer] : [];

/** Where a query's key is: a node's file and line, a name's module and name. */
function whereOf(key: unknown): string {
  if (typeof key === "string") {
    return key.replace("\n", " ");
  }
  const node = key as ts.Node;
  const source = node.getSourceFile();
  const file = source.fileName.startsWith(`${PLATFORM}/`)
    ? posix.relative(PLATFORM, source.fileName) : source.fileName;
  return `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
}

/**
 * The one solver of the guard's searches: each search that may reach itself, directly or
 * through another (the net's and `Modules`'), is a kind of query (`kind`), keyed by a node or a
 * name, whose answer is a set that only gains members (`members`: a list's elements, a measure
 * once true, a value or a text once found), each a syntax node, a name, a figure or a tuple
 * of them, so drawn from the source and finite. A body never calls another: it asks, which
 * gives the asked query's answer so far and records that the asker read it, a query never
 * asked before going on the work list. When an answer gains a member, every query that read it
 * goes back on the work list, and the solver runs until the list is empty: the worklist
 * algorithm for the least fixpoint of monotone equations (chaotic iteration, Kildall 1973,
 * Cousot and Cousot 1977; Nielson, Nielson and Hankin, Principles of Program Analysis, 2.4 and
 * 6.1), asked on demand as salsa's queries are, and a cycle iterated from each query's initial
 * answer to its fixpoint as salsa's fixpoint cycles are (`cycle_initial`). That fixpoint is
 * the same whichever query is asked first, so a read of the files in any order finds the
 * same caps; the list is taken from its end. A kind whose body negates another's
 * answer (a value counted where no other is a measure) is of a higher stratum, as stratified
 * Datalog's negation is: it reads a lower stratum's answers only once that stratum is solved.
 * So no body runs inside another of its stratum (the stack holds at most a body a stratum);
 * every search ends, its answers finite and only gaining; nothing restarts from none; and the
 * bodies run at most Q + Σ growths(q) × readers(q) times (Q queries, each run once and once
 * more each time one it read gains): the sum of the answers' heights times the reads between
 * them, never once a path or a round. Growth is told by the members, never by a count, and an
 * answer that loses a member fails naming the query's kind, file and line: so no ceiling of
 * runs is kept, since a loss fails and a gain is finite.
 */
class Solver {
  /** The work list, a list a stratum. */
  readonly #lists: Query[][] = [];
  /** The query whose body is running, none outside a body. */
  #running: Query | undefined = undefined;
  /** Each object member's number, so a member's key is its identity (`#keyOf`). */
  readonly #numbers = new Map<object, number>();

  /**
   * A kind of query: its body, read for a key, and how it is asked (the function this gives),
   * from a body or from outside one, which solves it first.
   */
  kind<K, A>(name: string, stratum: number, none: A, members: (answer: A) => readonly unknown[],
             body: (key: K) => A): (key: K) => A {
    const kind: QueryKind = { name, stratum, none,
                              members: members as (answer: unknown) => readonly unknown[],
                              body: body as (key: unknown) => unknown };
    const queries = new Map<unknown, Query>();
    return (key) => this.#ask(kind, queries, key) as A;
  }

  #ask(kind: QueryKind, queries: Map<unknown, Query>, key: unknown): unknown {
    let query = queries.get(key);
    if (query === undefined) {
      query = { kind, key, answer: kind.none, members: new Set(), readers: new Set(),
                queued: false };
      this.#keys(query, kind.none).forEach((each) => query!.members.add(each));
      queries.set(key, query);
      this.#queue(query);
    }
    const asker = this.#running;
    if (asker !== undefined && kind.stratum > asker.kind.stratum) {
      throw new Error(`the limits guard's ${asker.kind.name} of ${whereOf(asker.key)} asks ` +
                      `${kind.name}, of a higher stratum`);
    }
    if (asker === undefined || kind.stratum < asker.kind.stratum) {
      this.#solve(kind.stratum);
    } else {
      query.readers.add(asker);
    }
    return query.answer;
  }

  /**
   * A member's key: a syntax node by its identity, a name or a figure by its value, a tuple by
   * its parts', each one of those.
   */
  #keyOf(member: unknown, query: Query): string {
    return (Array.isArray(member) ? member : [member]).map((part: unknown) => {
      if (part === null || typeof part !== "object") {
        return typeof part === "string" ? JSON.stringify(part) : `${typeof part}:${part}`;
      }
      if (Array.isArray(part) || typeof (part as ts.Node).kind !== "number"
          || typeof (part as ts.Node).pos !== "number") {
        throw new Error(`the limits guard's ${query.kind.name} of ${whereOf(query.key)} holds ` +
                        "a member that is no syntax node, name, figure or tuple of them");
      }
      let number = this.#numbers.get(part);
      if (number === undefined) {
        number = this.#numbers.size;
        this.#numbers.set(part, number);
      }
      return `#${number}`;
    }).join(",");
  }

  /** The keys of an answer's members. */
  #keys(query: Query, answer: unknown): Set<string> {
    return new Set(query.kind.members(answer).map((each) => this.#keyOf(each, query)));
  }

  #queue(query: Query): void {
    while (this.#lists.length <= query.kind.stratum) {
      this.#lists.push([]);
    }
    if (!query.queued) {
      query.queued = true;
      this.#lists[query.kind.stratum]!.push(query);
    }
  }

  /** Run the queries on the work list of `stratum` and below until none is left. */
  #solve(stratum: number): void {
    for (;;) {
      const list = this.#lists.slice(0, stratum + 1).find((each) => each.length > 0);
      const query = list?.pop();
      if (query === undefined) {
        return;
      }
      query.queued = false;
      const asker = this.#running;
      this.#running = query;
      let answer: unknown;
      try {
        answer = query.kind.body(query.key);
      } finally {
        this.#running = asker;
      }
      const keys = this.#keys(query, answer);
      const lost = [...query.members].find((each) => !keys.has(each));
      if (lost !== undefined) {
        throw new Error(`the limits guard's ${query.kind.name} of ${whereOf(query.key)} lost ` +
                        `a member it held (${lost}): a body whose answer does not only gain ` +
                        "(limits-guard-values.md)");
      }
      // No member was lost, so a key more is a member gained.
      if (keys.size > query.members.size) {
        keys.forEach((each) => query.members.add(each));
        query.answer = answer;
        query.readers.forEach((reader) => this.#queue(reader));
      }
    }
  }
}

/** The modules `read` holds, parsed once each, and the values of their constants. */
class Modules {
  readonly #read: Read;
  readonly #parsed = new Map<string, Module | null>();
  /** The searches below: `origin`, `value` and `delegates`. */
  readonly #solver = new Solver();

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
      if (ts.isEnumDeclaration(statement) && (ts.getModifiers(statement) ?? [])
        .some((modifier) => modifier.kind === ts.SyntaxKind.ConstKeyword)) {
        classes.add(statement.name.text);
        for (const member of statement.members) {
          if (ts.isIdentifier(member.name) && member.initializer !== undefined) {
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

  /**
   * Where `name`, a constant or a class, as `file` sees it, is defined: its module and name,
   * or null; unknown (`undefined`) while an import it follows is, so an import cycle is none.
   * Keyed by the module and the name, a line apart.
   */
  readonly #origin: (key: string) => readonly [string, string] | null | undefined =
    this.#solver.kind("origin", 0, undefined as readonly [string, string] | null | undefined,
      once, (key: string): readonly [string, string] | null | undefined => {
        const [file, name] = key.split("\n") as [string, string];
        const module = this.module(file);
        if (module === null || module.constants.has(name) || module.classes.has(name)) {
          return module === null ? null : [file, name] as const;
        }
        const imported = module.imports.get(name);
        return imported === undefined ? null : this.#origin(imported.join("\n"));
      });

  /** Where `name`, a constant or a class, as `file` sees it, is defined (`#origin`). */
  origin(file: string, name: string): readonly [string, string] | null {
    return this.#origin(`${file}\n${name}`) ?? null;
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

  /**
   * The number `expression` is, in the module it is in, or undefined where it is none the guard
   * can read: each operand and each name's definition its own query, so a constant defined
   * through itself is none.
   */
  readonly value = this.#solver.kind("value", 0, undefined as number | undefined, once,
    (expression: ts.Expression): number | undefined => {
      const at = bare(expression);
      const file = at.getSourceFile().fileName;
      if (ts.isNumericLiteral(at)) {
        return Number(at.text.replaceAll("_", ""));
      }
      if (ts.isPrefixUnaryExpression(at)) {
        const operand = this.value(at.operand);
        return operand === undefined ? undefined
          : at.operator === ts.SyntaxKind.MinusToken ? -operand
          : at.operator === ts.SyntaxKind.PlusToken ? operand : undefined;
      }
      if (ts.isBinaryExpression(at)) {
        const left = this.value(at.left);
        const right = this.value(at.right);
        return left === undefined || right === undefined ? undefined
          : arithmetic(at.operatorToken.kind, left, right);
      }
      if (ts.isIdentifier(at)) {
        const found = this.defined(file, at.text);
        return found === null ? undefined : this.value(found[1]);
      }
      if (ts.isPropertyAccessExpression(at) && ts.isIdentifier(at.expression)) {
        if (at.expression.text === "Number" && at.name.text === "MAX_SAFE_INTEGER") {
          return Number.MAX_SAFE_INTEGER;
        }
        const own = this.defined(file, `${at.expression.text}.${at.name.text}`);
        if (own !== null) {
          return this.value(own[1]);
        }
        const found = this.defined(file, at.expression.text);
        const field = found === null ? undefined : fieldsOf(found[1]).get(at.name.text);
        return field === undefined ? undefined : this.value(field);
      }
      if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)
          && ts.isIdentifier(at.expression.expression) && at.expression.expression.text === "Math"
          && Object.hasOwn(MATH, at.expression.name.text)) {
        const values = at.arguments.map((each) => this.value(each));
        return values.every((each) => each !== undefined)
          ? MATH[at.expression.name.text]!(...values) : undefined;
      }
      return undefined;
    });

  /**
   * The functions `file` refuses through (`Delegates`): each it declares (a function, or a
   * constant holding one) that hands a parameter to a refusal's text, directly or through
   * another such function (its own answer so far, read again as it grows), and each it imports
   * that its own module declares so.
   */
  readonly delegates = this.#solver.kind("delegates", 0, new Map() as Delegates,
    (answer) => [...answer].flatMap(([name, indexes]) =>
      [...indexes].map((index) => [name, index])),
    (file: string): Delegates => {
      const module = this.module(file);
      const found = new Map<string, Set<number>>();
      if (module === null) {
        return found;
      }
      /** Add `i` to the function `name`'s delegated parameters. */
      const add = (name: string, i: number): void => {
        found.set(name, new Set([...found.get(name) ?? [], i]));
      };
      for (const [local, [from, name]] of module.imports) {
        (this.delegates(from).get(name) ?? new Set()).forEach((i) => add(local, i));
      }
      const own = this.delegates(file);
      const collect = (node: ts.Node): void => {
        const name = ts.isFunctionLike(node) ? calledBy(node) : null;
        if (name !== null) {
          const indexes = new Map(argued(node as ts.SignatureDeclaration)
            .flatMap((parameter, i) =>
              ts.isIdentifier(parameter.name) ? [[parameter.name.text, i] as const] : []));
          const visit = (inner: ts.Node): void => {
            for (const refused of refusing(inner, own)) {
              for (const piece of pieces(refused)) {
                const i = typeof piece === "string" || !ts.isIdentifier(bare(piece)) ? undefined
                  : indexes.get((bare(piece) as ts.Identifier).text);
                if (i !== undefined) {
                  add(name, i);
                }
              }
            }
            ts.forEachChild(inner, visit);
          };
          ts.forEachChild(node, visit);
        }
        ts.forEachChild(node, collect);
      };
      collect(module.source);
      return found;
    });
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
      const value = modules.value(expression);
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

/**
 * A figure a text spells on its own: grouped or not, no part of a word, a name or a number,
 * a hyphenated unit after it taken (`32-byte`). A width in hex (`64 lowercase hex`) is an
 * id's or a digest's shape, which its pattern holds (`ids.ts`), no cap's figure.
 */
const FIGURE_IN_TEXT =
  /(?<![\w.,-])(?:\d{1,3}(?:,\d{3})+|\d+)(?!\w|-\d|[.,]\d|[\s-]+(?:lowercase\s+)?hex\b)/g;
/** A constant's name, as the source spells one (`TEXT_MAX`, `LIMITS.most`). */
const CONSTANT_NAME = /^[A-Z][A-Z0-9_]*$/;
/** What makes a refusal of its text: an error (`new Refusal`, `new Error`) or a `fail`. */
const REFUSER = /(?:^|\.)(?:\w*Error|Refusal|fail)$/;
/**
 * A figure with the unit after it (`4 MiB`, `30 days`, `300 s`, `80%`), a fraction too
 * (`1.5 MiB`): its whole part, its fraction and the word after it, a unit where `UNITS` names
 * one.
 */
const FIGURE_IN_UNIT = /(?<![\w.,-])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:\s?(%)|\s?([A-Za-z]+)\b)/g;
/** An answer's status that refuses (`plain(400, ...)`, `failure(c, 404, ...)`). */
const REFUSING_STATUS = /^[45]\d\d$/;

/**
 * Each function a module refuses through, by the name it is called by: the indexes of the
 * arguments it hands a refusal as its text (`refuse(name, what)` throwing `${name}: ${what}`).
 */
type Delegates = ReadonlyMap<string, ReadonlySet<number>>;

/**
 * The arguments of `at` that are a refusal's text: each of what `REFUSER` names, or of an
 * answer a refusing status literal is given to (`plain(413, TOO_LARGE)`), or those a function
 * of `delegates` hands a refusal (`refuse(name, "at most 64")`, `invalid(...)`).
 */
function refusing(at: ts.Node, delegates: Delegates): readonly ts.Expression[] {
  if (!ts.isNewExpression(at) && !ts.isCallExpression(at)) {
    return [];
  }
  const given = at.arguments ?? [];
  if (REFUSER.test(at.expression.getText())
      || given.some((each) => ts.isNumericLiteral(each) && REFUSING_STATUS.test(each.text))) {
    return given;
  }
  const callee = at.expression;
  const name = ts.isIdentifier(callee) ? callee.text
    : ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
  const held = name === undefined ? undefined : delegates.get(name);
  return held === undefined ? [] : given.filter((_, i) => held.has(i));
}

/** The name a function is called by: its declaration's, or the constant's it is the value of. */
function calledBy(at: ts.SignatureDeclaration): string | null {
  const name = at.name ?? (ts.isVariableDeclaration(at.parent) ? at.parent.name : undefined);
  return name !== undefined && ts.isIdentifier(name) ? name.text : null;
}

/**
 * Whether `node` is (part of) a refusal's text, as a whole and not an argument of another call
 * within it (`const done = spawnSync(...)`, its `done.stderr` refused): a refusing argument
 * (`refusing`), within its statement; the value of an object's field, any key, which an answer
 * carries its text in (`{ refused: "..." }`, `{ message }`, `{ note }`); or the value of a
 * constant, or what a function returns, that a refusal names (`named`, each name a refusal's
 * argument holds: `throw new Error(said(w))`). A query's or a command's text (`LIMIT 3`,
 * `2>&1`) is none.
 */
function refusal(node: ts.Node, named: ReadonlySet<string>, delegates: Delegates): boolean {
  let whole = true;
  let returned = false;
  for (let at = node.parent; at !== undefined && !ts.isSourceFile(at); at = at.parent) {
    if (refusing(at, delegates).some((each) => each.pos <= node.pos && node.end <= each.end)) {
      return true;
    }
    whole &&= !ts.isCallExpression(at) && !ts.isNewExpression(at);
    if (ts.isPropertyAssignment(at) && whole) {
      return true;
    }
    if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name)) {
      return whole && named.has(at.name.text);
    }
    returned ||= ts.isReturnStatement(at) && whole;
    if (ts.isFunctionLike(at)) {
      const body = ts.isArrowFunction(at) && !ts.isBlock(at.body) && whole;
      const name = calledBy(at);
      return (body || returned) && name !== null && named.has(name);
    }
    if (ts.isStatement(at) && !returned) {
      return false;
    }
  }
  return false;
}

/** Each name an argument of a refusal in `source` holds: the constants its text may be. */
function refusalNames(source: ts.SourceFile, delegates: Delegates): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node, within: boolean): void => {
    if (within && ts.isIdentifier(node)) {
      names.add(node.text);
    }
    const by = refusing(node, delegates);
    ts.forEachChild(node, (child) => visit(child, within || by.includes(child as ts.Expression)));
  };
  visit(source, false);
  return names;
}

/**
 * `amount` of `unit` (a `UNITS` entry) in its base, by what it measures: a time in ms, a share
 * in percent, any other number as it is (a size in bytes): a constant's value by the unit its
 * name says (`unitOf`), and a text's figure by the unit written after it (`FIGURE_IN_UNIT`).
 */
function measured(amount: number, unit: readonly [RegExp, number, Kind] | undefined): string {
  const kind = unit?.[2] === "time" || unit?.[2] === "share" ? unit[2] : "size";
  return `${kind}:${amount * (unit?.[1] ?? 1)}`;
}

/**
 * Each text in `files` that spells, as a literal figure, the value of a constant its module
 * defines or reads (`fail("1 to 128 characters")` in the module of `TEXT_MAX`): a copy of the
 * number that reads true only until the constant changes. A constant built from another
 * (`LIMIT_VALUE`, a pattern of `LIMIT_VALUE_MAX`) reads that one. A pattern's source
 * (`new RegExp`'s) is no message, and 0 and 1, the ends every range starts from, are no figure
 * of a cap. A figure in a unit (`UNITS`: `4 KiB`, `30 days`, `80%`) reads the constant of that
 * measure in its base. Not read: JSON and a constant only another module reads
 * (`limits-guard-text.md`, decisions 3 and 4).
 */
function spelledFigures(files: readonly string[], modules: Modules): string[] {
  return [...files].sort().flatMap((file) => {
    const module = modules.module(file)!;
    const values = new Map<number, string>();
    /** The same constants by their value in their unit's base (`measured`). */
    const scaled = new Map<string, string>();
    const seen = new Set<string>();
    /** The constants `node`, in `at`, names, by value: directly, or those it is built from. */
    const reads = (at: string, node: ts.Node): void => {
      const head = ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
        ? node.expression : node;
      if ((ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))
          && ts.isIdentifier(head) && CONSTANT_NAME.test(head.text)) {
        const name = node.getText();
        const value = modules.value(node as ts.Expression);
        const built = value === undefined && ts.isIdentifier(node)
          ? modules.defined(at, node.text) : null;
        if (value !== undefined && value > 1 && !values.has(value)) {
          values.set(value, name);
          const key = measured(value, unitNamed(unitOf(name)));
          scaled.set(key, scaled.get(key) ?? name);
        } else if (built !== null && !seen.has(`${built[0]} ${name}`)) {
          seen.add(`${built[0]} ${name}`);
          reads(built[0], built[1]);
        }
      }
      ts.forEachChild(node, (child) => reads(at, child));
    };
    reads(file, module.source);
    const delegates = modules.delegates(file);
    const named = refusalNames(module.source, delegates);
    const out: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isNewExpression(node) && node.expression.getText(module.source) === "RegExp") {
        return;
      }
      const texts = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
        ? [node.text] : ts.isTemplateExpression(node)
          ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)] : [];
      if (texts.length > 0 && refusal(node, named, delegates)) {
        const line = module.source.getLineAndCharacterOfPosition(
          node.getStart(module.source)).line + 1;
        for (const text of texts) {
          const united = new Set<number>();
          for (const match of text.matchAll(FIGURE_IN_UNIT)) {
            const unit = unitNamed(match[3] ?? match[4]!);
            const figure = Number(`${match[1]!.replaceAll(",", "")}${match[2] ?? ""}`);
            const name = unit === undefined ? undefined : scaled.get(measured(figure, unit));
            if (unit !== undefined) {
              united.add(match.index);
            }
            if (name !== undefined) {
              out.push(`${file}:${line}: a text spells ${match[0]}, ${name}'s figure, which ` +
                       `its module reads: write it from \${${name}}`);
            }
          }
          for (const match of text.matchAll(FIGURE_IN_TEXT)) {
            const name = united.has(match.index) ? undefined
              : values.get(Number(match[0].replaceAll(",", "")));
            if (name !== undefined) {
              out.push(`${file}:${line}: a text spells ${match[0]}, ${name}'s figure, which ` +
                       `its module reads: write it as \${${name}}`);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(module.source);
    return out;
  });
}

/** A literal cap the net finds: where, its figure as the source spells it, and what it bounds. */
interface Literal {
  readonly file: string;
  readonly line: number;
  readonly figure: string;
  readonly how: string;
}

/** The comparisons that bound: an equality is a code or an exact shape, never a bound. */
const ORDERS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken]);
/** A measure's last name: a list's, a map's, a text's or a buffer's size. */
const MEASURES: ReadonlySet<string> = new Set(["length", "size", "byteLength"]);
/** The methods that cut a value at their second argument, its end (`text.slice(0, 80)`). */
const CUTS: ReadonlySet<string> = new Set(["slice", "substring", "subarray"]);
/** The calls that clamp a value to their other arguments. */
const CLAMPS: ReadonlySet<string> = new Set(["Math.min", "Math.max"]);
/** The methods that call a function they are called on (`f.call(null, v, 8)`) or bind it. */
const FORWARDS: ReadonlySet<string> = new Set(["call", "apply", "bind"]);
/**
 * The library's names for the position a list method calls a function back with
 * (`filter((_, index) => ...)`, `reduce`'s `currentIndex`): a count of the list's elements
 * before the one it is called with.
 */
const INDEXES: ReadonlySet<string> = new Set(["index", "currentIndex"]);
/**
 * The assignments that step a running value by their right side (`first += 2`), as `+` or `-`
 * does in an `=` of the value itself (`x = x + 2`): a step bounds where the running value does.
 */
const STEPS: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.PlusEqualsToken,
                                                   ts.SyntaxKind.MinusEqualsToken]);
/** The list methods that add their arguments, from the one given, to the list they change. */
const ADDS: Readonly<Record<string, number>> = Object.freeze({ push: 0, unshift: 0, splice: 2 });
/**
 * The arithmetic a value carries through, changed: `room - 1` bounds where `room` would, and
 * `2 ** 20` or `1 << 20` spells a size in figures.
 */
const ARITHMETIC: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken, ts.SyntaxKind.AsteriskAsteriskToken, ts.SyntaxKind.LessThanLessThanToken]);
/** The operators whose value is one operand or the other: `max ?? 64` is either. */
const FALLBACKS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken]);
/** The calls that run their first argument's SQL, the rest bound to its `?`s (`sql.exec`). */
const QUERIES: ReadonlySet<string> = new Set(["exec"]);
/** The call that makes a statement of its first argument's SQL (`db.prepare(text)`). */
const PREPARES: ReadonlySet<string> = new Set(["prepare"]);
/** A statement's calls that bind their arguments to its `?`s in order (`page.all(after, n)`). */
const BINDS: ReadonlySet<string> = new Set(["all", "get", "run", "iterate", "bind"]);
/** A query's `LIMIT`, its count a figure, a `?` or a value joined in (`HOLE`). */
const LIMIT = /\bLIMIT\s+(\d+|\?|\u{E000})/giud;
/**
 * A query's order of a figure with a function's result or a subquery (`length(x) <= 4096`,
 * `(SELECT bytes ...) < 64`, either side), or such a value's range (`BETWEEN 1 AND 128`): a
 * column compared (`status < 200`) holds a code as often as a size, as a name holding no
 * measure does in source.
 */
const QUERY_ORDER = new RegExp("\\)\\s*(?:<=|>=|<|>)\\s*(\\d+)(?![\\w.])" +
  "|(?<![\\w.])(\\d+)\\s*(?:<=|>=|<|>)\\s*(?:\\w+\\s*)?\\(" +
  "|\\)\\s+BETWEEN\\s+(\\d+|\\?)\\s+AND\\s+(\\d+)(?![\\w.])", "gid");
/** The calls that round a value, which they carry: `Math.floor(max / 2)`. */
const ROUNDS: ReadonlySet<string> = new Set(["Math.floor", "Math.ceil", "Math.round", "Math.trunc"]);
/** A range quantifier, unescaped, with its bounds (`{1,128}`, `{8,}`); `{64}` is a shape. */
const QUANTIFIER = /(?<!\\)\{(\d+|\u{E000}),(\d*|\u{E000})\}/gu;
/**
 * Where a pattern's text holds a value a template or a `+` joins in (`{1,${max}}`,
 * `"{1," + max + "}"`): no figure of its own, the value read where it stands.
 */
const HOLE = "\u{E000}";
/**
 * A quantifier the value joined in next bounds: the text before it ends so. With
 * `QUANTIFIER_CLOSE`, the comma on one side or the other makes it a range; `{${n}}` is a shape.
 */
const QUANTIFIER_OPEN = /(?<!\\)\{(?:\d+|\u{E000})?,?$/u;
/** The text after such a value that closes its quantifier. */
const QUANTIFIER_CLOSE = /^(?:,(?:\d+|\u{E000})?)?\}/u;
/** A number spelled in hex, octal or binary: bits, a mode or a code unit, no count. */
const BITS = /^0[xob]/i;

/**
 * How the guard's program reads Worker and runner source: each file a root, no import
 * followed out of them (a package's types are no source of ours), the language's own library
 * for the methods a call resolves to.
 */
const PROGRAM: ts.CompilerOptions = Object.freeze({
  noEmit: true, allowJs: true, noResolve: true, types: [], lib: ["lib.esnext.d.ts"],
  skipLibCheck: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true,
  jsx: ts.JsxEmit.Preserve,
});
/** The library's files, parsed once for every program the guard makes. */
const LIBRARY = new Map<string, ts.SourceFile | undefined>();

/** A program of `files` (by path from `platform/`), its library read from TypeScript's own. */
function programOf(files: ReadonlyMap<string, string>): ts.Program {
  const host = ts.createCompilerHost(PROGRAM, true);
  const library = posix.dirname(ts.getDefaultLibFilePath(PROGRAM));
  const own = new Map([...files].map(([file, text]) => [posix.join(PLATFORM, file), text]));
  const ours = (path: string) => own.get(path);
  const theirs = (path: string) => path.startsWith(`${library}/`);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const folders = new Set([...own.keys()].flatMap((path) =>
    path.split("/").slice(1, -1).map((_, i, parts) => `/${parts.slice(0, i + 1).join("/")}`)));
  host.fileExists = (path) => own.has(path) || (theirs(path) && fileExists(path));
  host.directoryExists = (path) => folders.has(path.replace(/\/$/, "")) || theirs(`${path}/`);
  host.realpath = (path) => path;
  host.readFile = (path) => ours(path) ?? (theirs(path) ? readFile(path) : undefined);
  host.getSourceFile = (path, version) => {
    const text = ours(path);
    if (text !== undefined) {
      return ts.createSourceFile(path, text, version, true,
                                 KINDS[extname(path)] ?? ts.ScriptKind.TS);
    }
    if (!LIBRARY.has(path)) {
      const library = theirs(path) ? readFile(path) : undefined;
      LIBRARY.set(path, library === undefined ? undefined
        : ts.createSourceFile(path, library, version, true));
    }
    return LIBRARY.get(path);
  };
  return ts.createProgram([...own.keys()], PROGRAM, host);
}

/** Whether `node` joins text with `+`: a string or a template on one side, or such a join. */
function joins(node: ts.Node): node is ts.BinaryExpression {
  const text = (side: ts.Expression) => {
    const at = bare(side);
    return ts.isStringLiteralLike(at) || ts.isTemplateExpression(at) || joins(at);
  };
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken
    && (text(node.left) || text(node.right));
}

/**
 * Whether `parent` carries `child`'s value, as it is or changed by arithmetic, the one climb
 * `measure` reads down and a bound or a literal reads up (`limits-literals-guard.md` decision
 * 4): a wrapper (parentheses, `as`, `satisfies`, `!`, `<T>`), `+ - * / ** <<` but a text's
 * join, a sign, either branch of a conditional, either side of `??`, `||` or `&&`, the right
 * side of `,` or `=` (the value either is), and a rounding call. The log lists what it does
 * not climb, and why.
 */
function carries(parent: ts.Node, child: ts.Node): boolean {
  if (ts.isBinaryExpression(parent)) {
    const kind = parent.operatorToken.kind;
    return (ARITHMETIC.has(kind) && !joins(parent)) || FALLBACKS.has(kind)
      || ((kind === ts.SyntaxKind.CommaToken || kind === ts.SyntaxKind.EqualsToken)
          && parent.right === child);
  }
  return ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent)
    || ts.isSatisfiesExpression(parent) || ts.isNonNullExpression(parent)
    || ts.isTypeAssertionExpression(parent)
    || (ts.isPrefixUnaryExpression(parent) && (parent.operator === ts.SyntaxKind.MinusToken
                                               || parent.operator === ts.SyntaxKind.PlusToken))
    || (ts.isConditionalExpression(parent) && parent.condition !== child)
    || (ts.isCallExpression(parent) && ROUNDS.has(parent.expression.getText())
        && parent.arguments[0] === child);
}

/** The outermost expression carrying `node`'s value (`carries`): where it bounds, if it does. */
function climbed(node: ts.Node): ts.Node {
  let at = node;
  while (carries(at.parent, at)) {
    at = at.parent;
  }
  return at;
}

/** Whether `node` is a class's `static` member. */
const statics = (node: ts.Node): boolean => ts.canHaveModifiers(node)
  && (ts.getModifiers(node) ?? []).some((each) => each.kind === ts.SyntaxKind.StaticKeyword);

/** Whether `parent` only wraps `child`'s value (`bare`: parentheses, `as`, `Object.freeze`). */
const wraps = (parent: ts.Node, child: ts.Node): boolean => ts.isExpression(parent)
  && ts.isExpression(child) && parent !== child && bare(parent) === bare(child);

/**
 * Whether `parent` hands on `child`'s value as it is, one of the values it may be: a wrapper
 * (`wraps`), a conditional's branch, a side of `??`, `||` or `&&`: which function a call is
 * handed (`run(w ? f : g)`).
 */
const chosen = (parent: ts.Node, child: ts.Node): boolean => wraps(parent, child)
  || (ts.isConditionalExpression(parent) && parent.condition !== child)
  || (ts.isBinaryExpression(parent) && FALLBACKS.has(parent.operatorToken.kind));

/**
 * The node that holds the record `node` stands in, climbed through the records, fields and
 * wrappers around it: `caps`' declaration for `[128]`'s element, `Top.R`'s for
 * `{ most: 77 }`'s field.
 */
function recordOf(node: ts.Node): ts.Node {
  let at = node;
  while (ts.isObjectLiteralExpression(at.parent) || ts.isArrayLiteralExpression(at.parent)
         || (ts.isPropertyAssignment(at.parent) && at.parent.initializer === at)
         || wraps(at.parent, at)) {
    at = at.parent;
  }
  return at.parent;
}

/**
 * Whether `declaration` is the audit's to read or module-state's to refuse, so the net leaves
 * it: a name a module's top binds, a static of a class there, a member of an enum there, and
 * a field or element of a record one of those holds (`LIMITS.most`, `Top.R.most`). Every
 * other declaration is the net's, wherever it sits (`limits-literals-guard.md` decision 4).
 */
function audits(declaration: ts.Node): boolean {
  if (ts.isVariableDeclaration(declaration)) {
    const statement = declaration.parent.parent;
    return ts.isIdentifier(declaration.name) && ts.isVariableStatement(statement)
      && ts.isSourceFile(statement.parent);
  }
  if (ts.isPropertyDeclaration(declaration)) {
    return statics(declaration) && ts.isClassDeclaration(declaration.parent)
      && ts.isSourceFile(declaration.parent.parent);
  }
  if (ts.isEnumMember(declaration)) {
    return ts.isSourceFile(declaration.parent.parent);
  }
  return ts.isPropertyAssignment(declaration) && audits(recordOf(declaration));
}

/** The operands `node` carries (`carries`), the way `measure` reads down. */
function carried(node: ts.Node): ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    if (ts.isExpression(child) && carries(node, child)) {
      children.push(child);
    }
  });
  return children;
}

/** Whether `expression` is spelled in figures alone: `64 - 1`, `(12 * 2)`. */
function figured(expression: ts.Node): boolean {
  return ts.isNumericLiteral(expression)
    || (!ts.isConditionalExpression(expression) && carried(expression).length > 0
        && carried(expression).every(figured));
}

/**
 * A text's parts as written, each with the node that spells it: each string's or template
 * part's text, and each value a template or a `+` joins in between them.
 */
function parts(source: ts.Expression): (readonly [string | ts.Expression, ts.Node])[] {
  if (joins(source)) {
    return [...parts(source.left), ...parts(source.right)];
  }
  const at = bare(source);
  return ts.isStringLiteralLike(at) ? [[at.text, at]]
    : ts.isTemplateExpression(at) ? [[at.head.text, at.head], ...at.templateSpans.flatMap(
      (span) => [[span.expression, span.expression], [span.literal.text, span.literal]] as const)]
    : at !== source && joins(at) ? parts(at) : [[source, source]];
}

/** A text's parts as written (`parts`), without their nodes. */
const pieces = (source: ts.Expression): (string | ts.Expression)[] =>
  parts(source).map(([part]) => part);

/** The text `parts` spell, each value joined in a `HOLE`. */
const joined = (parts: readonly (string | ts.Expression)[]): string =>
  parts.map((part) => typeof part === "string" ? part : HOLE).join("");

/**
 * The range quantifier a value (`climbed`) a template or a `+` joins into text bounds, as the
 * text before and after it spells it (`{1,` and `}`), or null where it bounds none: one rule
 * for both joins. An exact one (`{${n}}`, no comma either side) is a shape.
 */
function quantified(at: ts.Node): readonly [string, string] | null {
  let root: ts.Node = ts.isTemplateSpan(at.parent) ? at.parent.parent : at;
  while (ts.isParenthesizedExpression(root.parent) || joins(root.parent)) {
    root = root.parent;
  }
  const parts = root === at ? [] : pieces(root as ts.Expression);
  const i = parts.indexOf(at as ts.Expression);
  const open = i < 0 ? null : QUANTIFIER_OPEN.exec(joined(parts.slice(0, i)));
  const close = i < 0 ? null : QUANTIFIER_CLOSE.exec(joined(parts.slice(i + 1)));
  return open !== null && close !== null
    && (open[0].endsWith(",") || close[0].startsWith(",")) ? [open[0], close[0]] : null;
}

/** A call's arguments, none where a `new` takes none. */
const argumentsOf = (call: ts.CallExpression | ts.NewExpression): readonly ts.Expression[] =>
  call.arguments ?? [];

/**
 * What `at` returns, as written: each `return`'s value in its own body (a nested function's or
 * class's are theirs), or its arrow's expression.
 */
function returnedValues(at: ts.SignatureDeclaration): ts.Expression[] {
  const body = (at as ts.FunctionLikeDeclaration).body;
  const returned: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isReturnStatement(node) && node.expression !== undefined) {
      returned.push(node.expression);
    } else if (!ts.isFunctionLike(node) && !ts.isClassLike(node)) {
      ts.forEachChild(node, visit);
    }
  };
  if (body !== undefined && ts.isBlock(body)) {
    ts.forEachChild(body, visit);
  } else if (body !== undefined) {
    returned.push(body as ts.Expression);
  }
  return returned;
}

/** The name a function is known by in a finding: its own, its constant's, its class's. */
function nameOf(at: ts.SignatureDeclaration): string {
  if (ts.isConstructorDeclaration(at)) {
    return at.parent.name?.text ?? "a class";
  }
  const named = at.name ?? (ts.isPropertyAssignment(at.parent) ? at.parent.name : undefined);
  return named !== undefined && !ts.isComputedPropertyName(named) ? named.getText()
    : calledBy(at) ?? "a function";
}

/**
 * The net over `files` (by path from `platform/`, Worker and runner source), as a read: each
 * call reads the places in the files it is handed that no call read yet, in path order, and
 * gives every literal cap in `files` the places read so far bound, with each pattern's
 * quantifier bound (the tree test reads a workspace a test, each under a third of its budget,
 * `limits-guard-values.md`). A literal cap: a number
 * literal of 2 or more, written in decimal, whose value bounds a measure of what it is set
 * against. The net reads backwards from each place a value bounds (`limits-literals-guard.md`,
 * its research of review 6140f): an order (`<`, `<=`, `>`, `>=`) with a measure (a `.length`,
 * `.size` or `.byteLength`, a call's result, or a name holding one: a `let` given one, a
 * parameter whose default or caller's argument is one, a list method's index, `measured`) on
 * its other side; a cut's end (`.slice(0, 80)`); a clamp (`Math.min`) of a measure; a range
 * quantifier a template or a `+` joins a value into (`{1,${max}}`); a running value's step
 * (`first += 2`) where the running value bounds; and a query's `LIMIT` and the figure it
 * orders with a function's result or a subquery (`query`), a query's or a pattern's text read
 * through a constant or a call that holds it (`spelled`), a `LIMIT ?` read to the value bound
 * to it. A migration's SQL is no query read so: `frozen-bounds` holds every number in it.
 * Each operand there is read down (`value`): through
 * what carries it (`carries`), and from a name or a field to its declaration, as the checker
 * resolves it (imports followed), wherever the declaration sits: a holder's initializer, a
 * parameter's default and each call's argument to it (`printable(v, 128)`), a destructured
 * name's default and its source's field (a parameter's, each caller's object's), each
 * element or field an index's type admits (`o["most"]`, `caps[i]`, `o[kind]`), what a call
 * or a getter returns (`returns`), each object's field the checker types by a type's or a
 * class's field (`typed`: `{ max: 64 }` given to `o: { max: number }`), and each heir's field
 * read through a base or an interface (`l.name` of `L`); each value a later `=` or a
 * constructor gives a name, a parameter or a field, and each member a method adds
 * (`caps.push(128)`, `Object.assign`); a record a parameter takes from its callers, read at a
 * key; and the calls
 * of a function given as a value (`callers`: `run(fn)` calling `fn(128)`, a returned function,
 * a type's method or function-typed field, `.call`, `.apply`, `.bind`, a tagged template). The
 * logs list every expression kind and every way a call names a function, followed or owed
 * (`limits-literals-guard.md`, review 6140g; `limits-guard-bounds.md`;
 * `limits-guard-values.md`). Each search and each read is a query of the one solver
 * (`Solver`): none runs inside another, and each ends. A declaration the audit reads or
 * module-state refuses (`audits`) ends the read, and a running value's start is none
 * (`given`). An order with no measure bounds a parameter it reads (`max > 0`), never a
 * literal, as `status >= 400` is no cap. Never one: 0 and 1, every range's ends; a hex, octal
 * or binary spelling (`0o600`, `0xd800`), bits, a mode or a code unit; an equality
 * (`=== 64`), a code or an exact shape; an exact quantifier (`{64}`), a shape; an offset or a
 * ratio of another value (`max - 2`, `v.length - 3`); an argument of a library's call but a
 * cut's end and a clamp, the library's own parameter (a radix, a buffer's size, a timer).
 * And a range quantifier's bound spelled in a pattern (`{1,128}`, `{8,}`).
 */
function literalCaps(files: ReadonlyMap<string, string>):
    (read: ReadonlySet<string>) => Literal[] {
  const program = programOf(files);
  const checker = program.getTypeChecker();
  /** Whether each source file the checker reaches is one of `files`, as `ours` finds it once. */
  const owned = new Map<ts.SourceFile, boolean>();
  const ours = (source: ts.SourceFile): boolean => {
    if (!owned.has(source)) {
      owned.set(source, files.has(posix.relative(PLATFORM, source.fileName)));
    }
    return owned.get(source)!;
  };
  const sources = [...files.keys()].sort().map((file) =>
    [file, program.getSourceFile(posix.join(PLATFORM, file))!] as const);
  /** Each call's function, as `declared` resolves it once. */
  const resolved = new Map<ts.CallExpression | ts.NewExpression, ts.SignatureDeclaration | null>();
  /** Whether `at` is a function with a body to read. */
  const bodied = (at: ts.Node | undefined): boolean =>
    at !== undefined && ts.isFunctionLike(at) && "body" in at && at.body !== undefined;
  /**
   * The function in `files` a call resolves to, with a body to read: for an overload's
   * signature, the declaration with a body among its function's (`over(v, 46)`).
   */
  const declared = (call: ts.CallExpression | ts.NewExpression) => {
    if (!resolved.has(call)) {
      const at = checker.getResolvedSignature(call)?.declaration;
      const body: ts.Node | undefined = at === undefined || ts.isJSDocSignature(at)
        || bodied(at) ? at
        : ts.isConstructorDeclaration(at)
          ? at.parent.members.find((each) => ts.isConstructorDeclaration(each) && bodied(each))
        : at.name === undefined ? undefined
        : checker.getSymbolAtLocation(at.name)?.declarations?.find(bodied);
      resolved.set(call, body !== undefined && bodied(body) && ours(body.getSourceFile())
        ? body as ts.SignatureDeclaration : null);
    }
    return resolved.get(call)!;
  };
  /**
   * The declaration in `files` a name or a field's read names (`max`, `l.name`,
   * `this.#o.most`), an import followed to its own.
   */
  const named = (node: ts.Node): ts.Node | undefined => {
    let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name
      : node);
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    const at = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    return at !== undefined && ours(at.getSourceFile()) ? at : undefined;
  };
  /** The declaration in `files` of the field `key` of `object`'s type (`o["most"]`, `{ most }`). */
  const fieldOf = (object: ts.Node, key: string): ts.Node | undefined => {
    const field = checker.getPropertyOfType(checker.getTypeAtLocation(object), key);
    const at = field?.valueDeclaration ?? field?.declarations?.[0];
    return at !== undefined && ours(at.getSourceFile()) ? at : undefined;
  };
  /**
   * The net's searches (`Solver`): the searches below of stratum `SEARCH` (`fieldsAt`, `heirs`,
   * `recordsOf`, `changes`, `callers`, `passed`, `measured`, `spelled`), and the reads of
   * stratum `READ` (`value`, `declaration`, `returns`), which count a value only where no other
   * is a measure, so read the searches solved.
   */
  const solver = new Solver();
  const SEARCH = 0;
  const READ = 1;
  /**
   * What an index reads, by the keys its type admits as the checker reads it: for a literal's
   * (`"most"`, `0`, a `const` holding one) or each member of a union of literals
   * (`kind: "strings" | "lines"`), the field it names on the object's type, else the element
   * of the list the object holds; for any wider (`string`, `number`), every element or field
   * of the list or record the object holds (`caps[i]`, a `Record<string, ...>`'s literal). The
   * lists and records the object holds are each its name may (`recordsOf`), a parameter's from
   * its callers, and the members a change gives them (`changes`: `caps.push(128)`). A field is
   * its declaration, an element its expression.
   */
  const fieldsAt = solver.kind("fieldsAt", SEARCH, [] as readonly ts.Node[], elements,
    (access: ts.ElementAccessExpression): readonly ts.Node[] => {
      const key = checker.getTypeAtLocation(access.argumentExpression);
      const literals = (key.isUnion() ? key.types : [key]).map((each) =>
        each.isStringLiteral() || each.isNumberLiteral() ? String(each.value) : undefined);
      const holder = named(bare(access.expression));
      const records = holder === undefined ? [] : recordsOf(holder);
      const added = holder === undefined ? [] : changes(holder);
      /** The members of `records` and `added` the key `each` names: a list's added at any. */
      const keyed = (each: string): (ts.Node | undefined)[] => [
        ...records.map((record) => ts.isArrayLiteralExpression(record)
          ? record.elements[Number(each)]
          : record.properties.find((field) => label(field) === each)),
        ...added.filter((member) => ts.isExpression(member) || label(member) === each)];
      const found = literals.every((each) => each !== undefined)
        ? literals.flatMap((each) => [fieldOf(access.expression, each!), ...keyed(each!)])
        : [...records.flatMap((record): readonly ts.Node[] =>
          ts.isArrayLiteralExpression(record) ? record.elements : record.properties), ...added];
      return [...new Set(found.filter((each) => each !== undefined
        && !ts.isSpreadElement(each) && !ts.isSpreadAssignment(each)) as ts.Node[])];
    });
  /**
   * The name a read, a target or a callee ends in, by its text (`max`, `#most` of
   * `this.#most`, `strings` of `check.strings`, `caps` of `caps[0]`): what the indexes below
   * keep, so the checker resolves only what a declaration's own name could be.
   */
  const ending = (node: ts.Node): string | undefined => {
    let at = ts.isExpression(node) ? bare(node) : node;
    while (ts.isElementAccessExpression(at)) {
      at = bare(at.expression);
    }
    return ts.isIdentifier(at) || ts.isPrivateIdentifier(at) ? at.text
      : ts.isPropertyAccessExpression(at) ? at.name.text
      : undefined;
  };
  /** A declaration's own name, by its text. */
  const label = (node: ts.Node): string | undefined => {
    const name = (node as ts.NamedDeclaration).name;
    return name !== undefined && (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)
                                  || ts.isStringLiteral(name)) ? name.text : undefined;
  };
  /**
   * Each assignment's target in `files`, by the name it ends in (`ending`): of `=`, `+=`,
   * `++`, a place in a destructuring assignment's pattern (`[a] = [size]`,
   * `({ bytes } = next)`), a `for` target; an element's is its array's.
   */
  const targets = new Map<string, ts.Node[]>();
  const target = (node: ts.Node): void => {
    const pending = [node];
    for (let each = pending.pop(); each !== undefined; each = pending.pop()) {
      const at = ts.isExpression(each) ? bare(each) : each;
      const places = ts.isArrayLiteralExpression(at) ? [...at.elements]
        : ts.isObjectLiteralExpression(at) ? at.properties.map((one) =>
          ts.isPropertyAssignment(one) ? one.initializer
          : ts.isSpreadAssignment(one) ? one.expression : one)
        : ts.isSpreadElement(at) ? [at.expression]
        : ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ? [at.left] : undefined;
      const name = places !== undefined ? undefined
        : ts.isShorthandPropertyAssignment(at) ? at.name.text : ending(at);
      if (places !== undefined) {
        pending.push(...places.reverse());
      } else if (name !== undefined) {
        targets.set(name, [...targets.get(name) ?? [], at]);
      }
    }
  };
  /**
   * Each class or interface in `files` that extends or implements another, by the name each
   * of its heritage clauses ends in: a member read through a base or an interface may hold
   * an heir's value (`heirs`), and a subclass's `new` may call its base's constructor.
   */
  const heritage = new Map<string, (ts.ClassLikeDeclaration | ts.InterfaceDeclaration)[]>();
  /**
   * Each call in `files`, by the name its callee ends in (`super`: its base), but a call by a
   * key (`keyed`); one with no argument too, whose result a function may be (`callers`).
   */
  const calls = new Map<string, (ts.CallExpression | ts.NewExpression)[]>();
  /** Each call in `files` by a key (`check[kind](v, 8)`), its key any type. */
  const keyed: ts.CallExpression[] = [];
  /**
   * Each declaration that may copy another by a new name (`const g = printable`,
   * `import { printable as g }`, `import g from`, `{ strings: s }`,
   * `const { strings: texts } = check`), by the name it may copy: the names a function may be
   * called by, each confirmed by the checker (`callers`).
   */
  const copies = new Map<string, ts.Node[]>();
  const copy = (from: string | undefined, to: ts.Node) => {
    if (from !== undefined && label(to) !== undefined) {
      copies.set(from, [...copies.get(from) ?? [], to]);
    }
  };
  /** Each object literal's field in `files`, by its name: the values a type's field is given. */
  const fields = new Map<string, ts.ObjectLiteralElementLike[]>();
  /**
   * Each reference in `files` that hands its value on, by the name it ends in (`ending`): a
   * call's argument, a returned value, the right side of `=`, a tagged template's tag, the
   * function `.call`, `.apply` or `.bind` is called on, and a shorthand field (`{ test }`):
   * where a function given as a value goes next (`callers`). One read by a key is kept apart
   * (`handedKeyed`), its function the field its key reads.
   */
  const handed = new Map<string, ts.Node[]>();
  const handedKeyed: ts.ElementAccessExpression[] = [];
  /** Whether `node`'s value is handed on where it stands (`handed`), a list's element too. */
  const handsOn = (node: ts.Expression): boolean => {
    const parent = node.parent;
    return ((ts.isCallExpression(parent) || ts.isNewExpression(parent))
            && argumentsOf(parent).includes(node))
      || ts.isArrayLiteralExpression(parent)
      || (ts.isReturnStatement(parent) && parent.expression === node)
      || (ts.isArrowFunction(parent) && parent.body === node)
      || (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
          && parent.right === node)
      || (ts.isTaggedTemplateExpression(parent) && parent.tag === node)
      || (ts.isPropertyAccessExpression(parent) && parent.expression === node
          && FORWARDS.has(parent.name.text));
  };
  for (const [, source] of sources) {
    const visit = (node: ts.Node): void => {
      const field = ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)
        ? label(node) : undefined;
      if (field !== undefined) {
        fields.set(field, [...fields.get(field) ?? [], node as ts.ObjectLiteralElementLike]);
      }
      const reference = ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)
        || ts.isElementAccessExpression(node);
      let slot: ts.Node = node;
      while (reference && chosen(slot.parent, slot)) {
        slot = slot.parent;
      }
      const hands = reference && handsOn(slot as ts.Expression);
      const hand = ts.isShorthandPropertyAssignment(node) ? node.name.text
        : hands && !ts.isElementAccessExpression(node) ? ending(node) : undefined;
      if (hands && ts.isElementAccessExpression(node)) {
        handedKeyed.push(node);
      } else if (hand !== undefined) {
        handed.set(hand, [...handed.get(hand) ?? [], node]);
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
          && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
        target(node.left);
      } else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
                 && (node.operator === ts.SyntaxKind.PlusPlusToken
                     || node.operator === ts.SyntaxKind.MinusMinusToken)) {
        target(node.operand);
      } else if ((ts.isForOfStatement(node) || ts.isForInStatement(node))
                 && !ts.isVariableDeclarationList(node.initializer)) {
        target(node.initializer);
      } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        let base: ts.Node | undefined = node.expression;
        if (base.kind === ts.SyntaxKind.SuperKeyword) {
          while (base !== undefined && !ts.isClassLike(base)) {
            base = base.parent;
          }
          base = base?.heritageClauses?.find((each) =>
            each.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
        }
        const name = base === undefined ? undefined : ending(base);
        if (ts.isCallExpression(node) && ts.isElementAccessExpression(bare(node.expression))) {
          keyed.push(node);
        } else if (name !== undefined) {
          calls.set(name, [...calls.get(name) ?? [], node]);
        }
      } else if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node))
                 && node.initializer !== undefined) {
        copy(ending(node.initializer), node);
      } else if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
        copy((node.propertyName ?? node.name).text, node);
      } else if (ts.isImportClause(node)) {
        copy("default", node);
      } else if (ts.isBindingElement(node) && node.propertyName !== undefined) {
        copy(label({ name: node.propertyName } as ts.NamedDeclaration), node);
      } else if (ts.isClassLike(node) || ts.isInterfaceDeclaration(node)) {
        for (const each of (node.heritageClauses ?? []).flatMap((clause) => clause.types)) {
          const name = ending(each.expression);
          if (name !== undefined) {
            heritage.set(name, [...heritage.get(name) ?? [], node]);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  /**
   * The value an assignment gives the target `leaf` (an expression, or a declaration where
   * the value is a field read: `({ bytes: b } = next)`), found at the target's place in the
   * assignment's pattern (`[a] = [size]`); none for a `for` target. It is running where it
   * changes the target from its own value (`+=`, `++`, `grown = grown * 2`), its value then
   * the change (`bytes += chunk.length`) or none.
   */
  const assignment = (leaf: ts.Node, at: ts.Node):
      { readonly value: ts.Node | undefined; readonly running: boolean;
        readonly step?: ts.Expression | undefined } => {
    const path: (string | number)[] = [];
    let place = leaf;
    for (;;) {
      const parent = place.parent;
      if (ts.isArrayLiteralExpression(parent)) {
        path.unshift(parent.elements.indexOf(place as ts.Expression));
      } else if (ts.isShorthandPropertyAssignment(place) || (ts.isPropertyAssignment(parent)
                                                            && parent.initializer === place)) {
        path.unshift(label(ts.isShorthandPropertyAssignment(place) ? place : parent) ?? "");
        place = ts.isShorthandPropertyAssignment(place) ? place : parent;
      } else if (!wraps(parent, place)) {
        break;
      }
      place = place.parent;
    }
    const parent = place.parent;
    /** Whether `node` reads `at`: a shorthand field (`{ lo }`) the name it copies (`holding`). */
    const reads = (node: ts.Node): boolean => (ts.isShorthandPropertyAssignment(node)
      ? holding(node) === at
      : ending(node) === label(at) && (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))
        && named(node) === at)
      || ts.forEachChild(node, reads) === true;
    if (ts.isBinaryExpression(parent) && parent.left === place) {
      const kind = parent.operatorToken.kind;
      if (kind !== ts.SyntaxKind.EqualsToken) {
        return { value: parent.right, running: true,
                 step: STEPS.has(kind) ? parent.right : undefined };
      }
      const right = bare(parent.right);
      const step = path.length === 0 && ts.isBinaryExpression(right)
        && (right.operatorToken.kind === ts.SyntaxKind.PlusToken
            || right.operatorToken.kind === ts.SyntaxKind.MinusToken)
        ? (reads(right.left) && !reads(right.right) ? right.right
          : right.operatorToken.kind === ts.SyntaxKind.PlusToken && reads(right.right)
            && !reads(right.left) ? right.left : undefined) : undefined;
      let value: ts.Node | undefined = parent.right;
      for (const step of path) {
        const record: ts.Expression | undefined = value !== undefined && ts.isExpression(value)
          ? bare(value) : undefined;
        value = record === undefined ? undefined
          : typeof step === "number" ? (ts.isArrayLiteralExpression(record)
            ? record.elements[step] : undefined)
          : ts.isObjectLiteralExpression(record)
            ? record.properties.find((each) => label(each) === step) : fieldOf(record, step);
      }
      return { value: value !== undefined && ts.isSpreadElement(value) ? undefined : value,
               running: reads(parent.right), step };
    }
    return { value: undefined, running: ts.isPrefixUnaryExpression(parent)
      || ts.isPostfixUnaryExpression(parent) };
  };
  /** What each declaration is given after it, as `given` finds it once. */
  const later = new Map<ts.Node, { readonly values: readonly ts.Node[];
                                   readonly members: readonly ts.Node[];
                                   readonly steps: readonly ts.Expression[];
                                   readonly running: boolean }>();
  /**
   * What code in `files` gives `at` after its declaration, each target its name ends resolved
   * to it: each value a later `=` gives it, a field's in its constructor too (`values`); each
   * element an element's `=` gives the list it holds (`members`); and whether a target is
   * running (`assignment`), so `at` holds a running value, whose start no read takes for a
   * bound (`limits-guard-bounds.md` decision 4).
   */
  const given = (at: ts.Node): { readonly values: readonly ts.Node[];
                                 readonly members: readonly ts.Node[];
                                 readonly steps: readonly ts.Expression[];
                                 readonly running: boolean } => {
    if (!later.has(at)) {
      const values: ts.Node[] = [];
      const members: ts.Node[] = [];
      const steps: ts.Expression[] = [];
      let running = false;
      for (const each of targets.get(label(at) ?? "") ?? []) {
        let base = each;
        while (ts.isElementAccessExpression(base)) {
          base = bare(base.expression);
        }
        if (holding(base) === at) {
          const how = assignment(each, at);
          running ||= how.running;
          if (how.step !== undefined && base === each) {
            steps.push(how.step);
          }
          if (how.value !== undefined) {
            (base === each ? values : members).push(how.value);
          }
        }
      }
      later.set(at, { values, members, steps, running });
    }
    return later.get(at)!;
  };
  /**
   * Every class or interface in `files` that extends or implements `at`, at any depth: each
   * heritage clause its name ends (`heritage`), resolved by the checker to `at`.
   */
  const heirs = solver.kind("heirs", SEARCH,
    [] as readonly (ts.ClassLikeDeclaration | ts.InterfaceDeclaration)[], elements,
    (at: ts.Node): readonly (ts.ClassLikeDeclaration | ts.InterfaceDeclaration)[] => {
      const direct = (heritage.get(label(at) ?? "") ?? []).filter((each) =>
        (each.heritageClauses ?? []).some((clause) =>
          clause.types.some((type) => named(type.expression) === at)));
      return [...new Set(direct.flatMap((each) => [each, ...heirs(each)]))];
    });
  /**
   * The members of `at`'s heirs that `at` names too, when `at` is a class's or an
   * interface's field or parameter property: a read through the base (`b.most`, `l.name`)
   * may hold any of their values.
   */
  const overriding = (at: ts.Node): ts.Node[] => {
    const owner = ts.isParameter(at) && ts.isParameterPropertyDeclaration(at, at.parent)
      ? at.parent.parent
      : (ts.isPropertyDeclaration(at) || ts.isPropertySignature(at)) ? at.parent : undefined;
    const name = label(at);
    return owner === undefined || name === undefined
      || !(ts.isClassLike(owner) || ts.isInterfaceDeclaration(owner)) ? []
      : heirs(owner).flatMap((heir) => [
        ...(heir.members as ts.NodeArray<ts.Node>).filter((member) =>
          (ts.isPropertyDeclaration(member) || ts.isPropertySignature(member))
          && label(member) === name),
        ...(heir.members as ts.NodeArray<ts.Node>).filter(ts.isConstructorDeclaration)
          .flatMap((constructor) => constructor.parameters.filter((parameter) =>
            ts.isParameterPropertyDeclaration(parameter, constructor)
            && label(parameter) === name)),
      ]);
  };
  /** A read's literals before any is read. */
  const NONE: readonly ts.Node[] = [];
  /**
   * Read the value `node` down to the literals it holds, each a cap where `counted`: through
   * what carries it, a figure beside another value an offset or a ratio, no cap (`max - 2`);
   * an element or a field an index of a literal type names (`caps[0]`, `o["most"]`,
   * `o[key]`); and a name or a field, at its declaration (`declaration`). Each read is a query
   * of stratum `READ`, one where its value counts and one where it does not, its answer the
   * literals it reads that count (the caps).
   */
  const valueRead = (counted: boolean) => solver.kind(counted ? "value (counted)" : "value",
    READ, NONE, elements, (node: ts.Node): readonly ts.Node[] => {
      if (ts.isNumericLiteral(node)) {
        return counted ? [node] : NONE;
      }
      const found: ts.Node[] = [];
      const operands = carried(node);
      const arithmetic = ts.isBinaryExpression(node) && ARITHMETIC.has(node.operatorToken.kind);
      for (const each of operands) {
        found.push(...value(each, counted && (!arithmetic || operands.every((other) =>
          other === each || figured(other)))));
      }
      if (ts.isElementAccessExpression(node)) {
        fieldsAt(node).forEach((each) => found.push(...read(each, counted)));
      } else if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
        const held = named(node);
        if (held !== undefined) {
          found.push(...declaration(held, counted));
        }
        const record = ts.isPropertyAccessExpression(node) ? named(bare(node.expression))
          : undefined;
        (record === undefined ? [] : changes(record))
          .filter((each) => label(each) === (node as ts.PropertyAccessExpression).name.text)
          .forEach((each) => found.push(...read(each, counted)));
      } else if (ts.isCallExpression(node)) {
        const called = declared(node);
        if (called !== null) {
          found.push(...returns(called, counted));
        }
      }
      return [...new Set(found)];
    });
  const [valueOut, valueIn] = [valueRead(false), valueRead(true)];
  /** The literals the value `node` holds that count (`valueRead`), where it counts or not. */
  const value = (node: ts.Node, counted: boolean): readonly ts.Node[] =>
    (counted ? valueIn : valueOut)(node);
  /**
   * Read what `at` returns: an arrow's expression body, or each `return`'s value in its body
   * (none of a function nested in it), a returned condition's branches each its own, and a
   * returned local `const` its initializer, as `measure` follows a `const`, each followed once
   * (`followed`, the body's own work list). These are alternatives, as a condition's branches
   * are, so each is read whole, not as an operand; but a function returning a measure in any of
   * them computes one, as a call's result is a measure (`measure`), so each is counted only
   * where no other is a measure: `valueBytes`' 4 for `null` beside `String(value).length` is no
   * cap, `limit`'s 8 beside `MOST` is one, spelled `if (wide) { return MOST; } return 8;` or
   * `return wide ? MOST : 8;`.
   */
  const returnsRead = (counted: boolean) => solver.kind(
    counted ? "returns (counted)" : "returns", READ, NONE, elements,
    (at: ts.SignatureDeclaration): readonly ts.Node[] => {
      const body = (at as ts.FunctionLikeDeclaration).body;
      const returned: ts.Expression[] = [];
      const followed = new Set<ts.Node>();
      const pending = returnedValues(at).reverse();
      for (let each = pending.pop(); each !== undefined; each = pending.pop()) {
        const bared = bare(each);
        const held = ts.isIdentifier(bared) && body !== undefined
          ? checker.getSymbolAtLocation(bared)?.valueDeclaration : undefined;
        if (ts.isConditionalExpression(bared)) {
          pending.push(bared.whenFalse, bared.whenTrue);
        } else if (held !== undefined && ts.isVariableDeclaration(held)
                   && (ts.getCombinedNodeFlags(held) & ts.NodeFlags.Const) !== 0
                   && held.initializer !== undefined && held.pos >= body!.pos
                   && held.end <= body!.end) {
          if (!followed.has(held)) {
            followed.add(held);
            pending.push(held.initializer);
          }
        } else {
          returned.push(each);
        }
      }
      return [...new Set(returned.flatMap((each) => value(each, counted
        && !returned.some((other) => other !== each && measure(other)))))];
    });
  const [returnsOut, returnsIn] = [returnsRead(false), returnsRead(true)];
  /** The literals what `at` returns holds that count (`returnsRead`). */
  const returns = (at: ts.SignatureDeclaration, counted: boolean): readonly ts.Node[] =>
    (counted ? returnsIn : returnsOut)(at);
  /**
   * The value `at` holds, where it holds one the net reads: a declaration's initializer (a
   * name's, a field's, an enum member's) or a default export's; none where the audit reads it
   * or module-state refuses it (`audits`), or it holds a running value (`given`).
   */
  const holds = (at: ts.Node): ts.Expression | undefined =>
    audits(at) || given(at).running ? undefined
    : ts.isVariableDeclaration(at) || ts.isPropertyDeclaration(at) || ts.isPropertyAssignment(at)
      || ts.isEnumMember(at) ? at.initializer
    : ts.isExportAssignment(at) ? at.expression
    : undefined;
  /**
   * The lists and records `at` may hold, read at a key (`fieldsAt`): each value it holds
   * (`heldBy`), a parameter's default and each argument its callers pass it (`passed`) too, each
   * name read through to the declaration it names.
   */
  const recordsOf = solver.kind("recordsOf", SEARCH,
    [] as readonly (ts.ArrayLiteralExpression | ts.ObjectLiteralExpression)[], elements,
    (at: ts.Node): readonly (ts.ArrayLiteralExpression | ts.ObjectLiteralExpression)[] =>
      [...new Set([...ts.isParameter(at) ? [at.initializer, ...passed(at)] : [], ...heldBy(at)]
        .flatMap((each) => {
          const record = each !== undefined && ts.isExpression(each) ? bare(each) : undefined;
          const held = record !== undefined
            && (ts.isIdentifier(record) || ts.isPropertyAccessExpression(record))
            ? named(record) : undefined;
          return record !== undefined && (ts.isArrayLiteralExpression(record)
                                          || ts.isObjectLiteralExpression(record)) ? [record]
            : held !== undefined ? recordsOf(held) : [];
        }))]);
  /** Each call that changes a list or a record, with its target, by the name that ends in. */
  const changing = new Map<string, (readonly [ts.Expression,
                                              ts.CallExpression | ts.NewExpression])[]>();
  for (const call of [...Object.keys(ADDS), "assign"].flatMap((name) => calls.get(name) ?? [])) {
    const callee = call.expression;
    const into = !ts.isPropertyAccessExpression(callee) ? undefined
      : Object.hasOwn(ADDS, callee.name.text) ? callee.expression
      : callee.getText() === "Object.assign" ? argumentsOf(call)[0] : undefined;
    const name = into === undefined ? undefined : ending(into);
    if (name !== undefined) {
      changing.set(name, [...changing.get(name) ?? [], [into!, call]]);
    }
  }
  /**
   * The members code in `files` gives the list or record `at` holds after its declaration, but
   * one the audit reads: each element an element's `=` gives it (`given`), each a list method
   * adds (`ADDS`: `caps.push(128)`), and each field `Object.assign` copies into it
   * (`Object.assign(o, { most: 64 })`). A field is its declaration, an element its expression.
   */
  const changes = solver.kind("changes", SEARCH, [] as readonly ts.Node[], elements,
    (at: ts.Node): readonly ts.Node[] => {
      const members: ts.Node[] = audits(at) ? [] : [...given(at).members];
      for (const [into, call] of audits(at) ? [] : changing.get(label(at) ?? "") ?? []) {
        const method = (call.expression as ts.PropertyAccessExpression).name.text;
        const given = argumentsOf(call).filter((each) => !ts.isSpreadElement(each));
        members.push(...named(bare(into)) !== at ? []
          : Object.hasOwn(ADDS, method) ? given.slice(ADDS[method])
          : given.slice(1).flatMap((each) => {
            const record = bare(each);
            const held = ts.isIdentifier(record) || ts.isPropertyAccessExpression(record)
              ? named(record) : undefined;
            return (ts.isObjectLiteralExpression(record) ? [record]
              : held === undefined ? [] : recordsOf(held))
              .flatMap((one) => ts.isObjectLiteralExpression(one) ? [...one.properties] : []);
          }));
      }
      return [...new Set(members)];
    });
  /**
   * Each value `at` holds that the net reads, as alternatives: its initializer (`holds`) and
   * each value a later `=` gives it, a field's in its constructor too, a parameter's in its body
   * (`given`); none where the audit reads it or it holds a running value.
   */
  const heldBy = (at: ts.Node): ts.Node[] => audits(at) || given(at).running ? []
    : [...holds(at) === undefined ? [] : [holds(at)!], ...given(at).values];
  /** The literals `each` reads that count: a value's (`value`) or a declaration's. */
  const read = (each: ts.Node, counted: boolean): readonly ts.Node[] =>
    ts.isExpression(each) ? value(each, counted) : declaration(each, counted);
  /** Each field's contextual field, as `typed` finds it once: the type's field it is given to. */
  const contextual = new Map<ts.Node, readonly ts.Node[]>();
  /**
   * Each object literal's field in `files` the checker types by `at`, a type's field or a
   * class's (`{ max: 64 }` passed to `o: { max: number }`, `const l: L = { name: 190 }`): its
   * contextual type's field of that name is `at`.
   */
  const typed = (at: ts.Node): ts.Node[] => {
    const name = ts.isPropertySignature(at) || ts.isPropertyDeclaration(at)
      || (ts.isParameter(at) && ts.isParameterPropertyDeclaration(at, at.parent))
      ? label(at) : undefined;
    return (fields.get(name ?? "") ?? []).filter((each) => {
      if (!contextual.has(each)) {
        const type = checker.getContextualType(each.parent as ts.ObjectLiteralExpression);
        contextual.set(each, (type === undefined ? undefined
          : checker.getPropertyOfType(type, name!))?.declarations ?? []);
      }
      return contextual.get(each)!.includes(at);
    });
  };
  /**
   * Each argument `passed` reads, by the first parameter in the source it binds (its file's
   * path, then its place): what a finding names, whichever was read first.
   */
  const binds = new Map<ts.Expression, ts.ParameterDeclaration>();
  /**
   * What a reference, a field or an element holds: the declaration a shorthand field
   * (`{ strings }`) or an expression (`[printable][i]`'s element, an assignment's target)
   * names, or the field itself.
   */
  const holding = (each: ts.Node): ts.Node =>
    (ts.isShorthandPropertyAssignment(each)
      ? checker.getShorthandAssignmentValueSymbol(each)?.valueDeclaration
      : ts.isExpression(each) ? named(bare(each)) : each) ?? each;
  /**
   * The members a holder is given as, through which a call may call the function it holds: an
   * object literal's field, its contextual type's field of that name (`agentsAt` of
   * `SyncIgnoreTold`); a class's member, the member of that name of each type its class
   * extends or implements (an interface's method, a base's method it overrides).
   */
  const givenAs = (holder: ts.Node): ts.Node[] => {
    const name = label(holder);
    const types = ts.isObjectLiteralExpression(holder.parent)
      ? [checker.getContextualType(holder.parent)]
      : ts.isClassLike(holder.parent) ? (holder.parent.heritageClauses ?? [])
        .flatMap((clause) => clause.types).map((type) => checker.getTypeAtLocation(type))
      : [];
    return name === undefined ? [] : types.flatMap((type) => (type === undefined ? undefined
      : checker.getPropertyOfType(type, name))?.declarations ?? [])
      .filter((each) => each !== holder && ours(each.getSourceFile()));
  };
  /** Each read by a key that hands its value on, by the declaration holding what it reads. */
  const keyedReads = new Map<ts.Node | undefined, ts.ElementAccessExpression[]>();
  /** The reads by a key in `files` that hand on a field or an element of the record `at` holds. */
  const keyedBy = (at: ts.Node): readonly ts.ElementAccessExpression[] => {
    if (keyedReads.size === 0) {
      for (const each of handedKeyed) {
        const holder = named(bare(each.expression));
        keyedReads.set(holder, [...keyedReads.get(holder) ?? [], each]);
      }
    }
    return keyedReads.get(at) ?? [];
  };
  /**
   * The function a parameter or a local name is declared in, where every read of it is, as the
   * language scopes it; none for a name a module's top binds, a member, or a field.
   */
  const local = (at: ts.Node): ts.Node | undefined => {
    let scope: ts.Node | undefined = ts.isParameter(at) || ts.isVariableDeclaration(at)
      ? at.parent : undefined;
    while (scope !== undefined && !ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) {
      scope = scope.parent;
    }
    return scope !== undefined && ts.isSourceFile(scope) ? undefined : scope;
  };
  /** A call of a function: the call, and the arguments it binds the parameters to, in order. */
  type Call = readonly [ts.Node, readonly (ts.Expression | undefined)[]];
  /** A library's call a function is handed to: the call, the argument, the arguments bound. */
  type Back = readonly [ts.CallExpression | ts.NewExpression, number, number];
  /** A function's calls, and the library's calls it is handed to (`calledBack`). */
  type Callers = { readonly calls: readonly Call[]; readonly calledBack: readonly Back[] };
  /** A function's callers before any is found. */
  const UNCALLED: Callers = { calls: [], calledBack: [] };
  /**
   * Each call in `files` of the function `at`, with the arguments it binds `at`'s parameters to
   * (none for a tagged template's text): each call by a name it may be called by (its own, its
   * holder's, its class's or a subclass's, `default` for a default export, a copy's: `copies`)
   * that the checker resolves to it (`declared`); each by a key that reads it (`keyed`); and each
   * through a holder its value is handed to (`handed`), where the checker resolves the call to
   * a type's signature, no declaration (`limits-guard-values.md`): a parameter it is passed to
   * (`run(fn)` calling `fn(128)`), a member it is given as (`givenAs`: `o.agentsAt(epoch, 4)`),
   * a name or a field `=` gives it, each call of a function returning it, `.call`, `.apply` and
   * `.bind`, and a tagged template; and each call of a library's function it is handed to
   * (`calledBack`). A holder, a place and a call keep every list of arguments `.bind` gave
   * the value they are reached with, each cut at `at`'s parameters an argument binds
   * (`argued`), past which an argument binds none: so the lists are finite, drawn from the
   * arguments the source binds. A call the checker resolves to `at` binds the empty list
   * too, beside each list its holder is known with, so no list a call binds is replaced by
   * another once a holder is reached: the answer only gains, whichever is reached first
   * (`limits-guard-values.md`). That reads a call typed as `at` as unbound even where only a
   * bound value reaches it, since its type admits `at` itself: an argument may be found
   * binding a parameter it does not. That may add a finding, or, where the argument is a
   * measure, hide a figure that is an alternative to the parameter (`declaration`, `returns`):
   * `t.cut(v.length)` through `Tools.cut: typeof cut`, given only `cut.bind(null, 3)`, with
   * `lim = 500` and `lim = n` alternatives in `cut`, misses 500. Its own work list
   * takes each holder and each place once a list; a returned function's callers are asked
   * (`callers`), as are `fieldsAt` and `heirs`.
   */
  const callers = solver.kind("callers", SEARCH, UNCALLED,
    (answer) => [...answer.calls.map(([call, given]) => [call, ...given]),
                 ...answer.calledBack],
    (at: ts.SignatureDeclaration): Callers => {
      const own = ts.isConstructorDeclaration(at) ? at.parent : at;
      /** The lists of arguments a holder, a place or a call is reached with, by its node. */
      type Reached = Map<ts.Node, (readonly (ts.Expression | undefined)[])[]>;
      /**
       * Add `list`, cut at `at`'s parameters, to `node`'s in `reached`, and give it, cut, if it
       * is new there.
       */
      const add = <T extends ts.Expression | undefined>(
        reached: Reached, node: ts.Node, list: readonly T[]): readonly T[] | null => {
        const cut = list.slice(0, argued(at).length);
        const lists = reached.get(node) ?? [];
        if (lists.some((each) => each.length === cut.length
                       && each.every((one, i) => one === cut[i]))) {
          return null;
        }
        reached.set(node, [...lists, cut]);
        return cut;
      };
      /** Each holder `at` may be called through, with each list of arguments `.bind` gave it. */
      const known: Reached = new Map();
      const names = new Set<string | undefined>([(ts.getCombinedModifierFlags(own as ts.Declaration)
        & ts.ModifierFlags.Default) !== 0 ? "default" : undefined]);
      const fresh: (readonly [ts.Node, readonly ts.Expression[]])[] = [];
      const places: (readonly [ts.Node, readonly ts.Expression[]])[] = [];
      /** Each place a value of `at` stands, with each list it stands there with. */
      const placed: Reached = new Map();
      /** Each call found, with each list of arguments it binds. */
      const found: Reached = new Map();
      const backs: Back[] = [];
      const hold = (each: ts.Node, before: readonly ts.Expression[]): void => {
        const cut = add(known, each, before);
        if (cut !== null) {
          names.add(ts.isExportAssignment(each) ? "default" : label(each));
          fresh.push([each, cut]);
        }
      };
      const reach = (node: ts.Node, before: readonly ts.Expression[]): void => {
        const cut = add(placed, node, before);
        if (cut !== null) {
          places.push([node, cut]);
        }
      };
      const call = (node: ts.Node, given: readonly (ts.Expression | undefined)[]): void => {
        add(found, node, given);
      };
      /** Each read of the record `member` sits in by a key that reads it and hands it on. */
      const keyedAt = (member: ts.Node, before: readonly ts.Expression[]): void => {
        for (const ref of keyedBy(recordOf(member))) {
          if (fieldsAt(ref).includes(member)) {
            reach(ref, before);
          }
        }
      };
      /** Where the value `node` stands is handed on: to a call, a holder or a caller. */
      const place = (node: ts.Node, before: readonly ts.Expression[]): void => {
        let slot = node;
        while (chosen(slot.parent, slot)) {
          slot = slot.parent;
        }
        const parent = slot.parent;
        const given = ts.isCallExpression(parent) || ts.isNewExpression(parent)
          ? argumentsOf(parent) : [];
        const index = given.indexOf(slot as ts.Expression);
        if ((ts.isCallExpression(parent) || ts.isNewExpression(parent))
            && parent.expression === slot) {
          call(parent, [...before, ...given]);
        } else if (index >= 0 && !given.slice(0, index).some(ts.isSpreadElement)) {
          const called = declared(parent as ts.CallExpression);
          const parameter = called === null || called === undefined ? undefined
            : argued(called)[index];
          if (parameter !== undefined && parameter.dotDotDotToken === undefined) {
            hold(parameter, before);
          } else if (called === null) {
            backs.push([parent as ts.CallExpression, index, before.length]);
          }
        } else if (ts.isPropertyAccessExpression(parent) && FORWARDS.has(parent.name.text)
                   && ts.isCallExpression(parent.parent) && parent.parent.expression === parent) {
          const forward = parent.parent;
          const list = forward.arguments[1] === undefined ? undefined
            : bare(forward.arguments[1]);
          if (parent.name.text === "bind") {
            reach(forward, [...before, ...forward.arguments.slice(1)]);
          } else if (parent.name.text === "call") {
            call(forward, [...before, ...forward.arguments.slice(1)]);
          } else if (list !== undefined && ts.isArrayLiteralExpression(list)) {
            call(forward, [...before, ...list.elements]);
          }
        } else if (ts.isTaggedTemplateExpression(parent) && parent.tag === slot) {
          call(parent, [...before, undefined, ...ts.isTemplateExpression(parent.template)
            ? parent.template.templateSpans.map((span) => span.expression) : []]);
        } else if (((ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent)
                     || ts.isPropertyAssignment(parent)) && parent.initializer === slot)
                   || (ts.isExportAssignment(parent) && parent.expression === slot)) {
          hold(parent, before);
        } else if (ts.isShorthandPropertyAssignment(slot)) {
          hold(slot, before);
        } else if (ts.isBinaryExpression(parent) && parent.right === slot
                   && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          const target = named(bare(parent.left));
          if (target !== undefined) {
            hold(target, before);
          }
        } else if (ts.isArrayLiteralExpression(parent)) {
          keyedAt(slot, before);
        } else if (ts.isReturnStatement(parent)
                   || (ts.isArrowFunction(parent) && parent.body === slot)) {
          let returner: ts.Node = parent;
          while (!ts.isFunctionLike(returner)) {
            returner = returner.parent;
          }
          callers(returner as ts.SignatureDeclaration).calls
            .forEach(([returned]) => reach(returned, before));
        }
      };
      hold(own, []);
      (ts.isConstructorDeclaration(at) ? heirs(own).filter(ts.isClassLike) : [])
        .forEach((each) => hold(each, []));
      if (ts.isExpression(own)) {
        reach(own, []);
      }
      while (fresh.length > 0 || places.length > 0) {
        const next = fresh.pop();
        if (next === undefined) {
          const [node, before] = places.pop()!;
          place(node, before);
          continue;
        }
        const [each, before] = next;
        givenAs(each).forEach((member) => hold(member, before));
        for (const name of names) {
          for (const copy of copies.get(name ?? "") ?? []) {
            const copied = ts.isVariableDeclaration(copy) || ts.isPropertyAssignment(copy)
              ? named(bare(copy.initializer!))
              : ts.isBindingElement(copy) ? fieldOf(copy.parent, name!)
              : named((copy as ts.NamedDeclaration).name!);
            (copied === undefined ? [] : known.get(copied) ?? [])
              .forEach((list) => hold(copy, list as readonly ts.Expression[]));
          }
        }
        const scope = local(each);
        for (const ref of handed.get(label(each) ?? "") ?? []) {
          if ((scope === undefined || (ref.pos >= scope.pos && ref.end <= scope.end
                                       && ref.getSourceFile() === scope.getSourceFile()))
              && holding(ref) === each) {
            reach(ref, before);
          }
        }
        if (ts.isObjectLiteralExpression(each.parent)) {
          keyedAt(each, before);
        }
      }
      for (const byName of [...names].flatMap((name) => calls.get(name ?? "") ?? [])) {
        const through = named(bare(byName.expression));
        [...declared(byName) === at ? [[]] : [],
         ...through === undefined ? [] : known.get(through) ?? []]
          .forEach((list) => call(byName, [...list, ...argumentsOf(byName)]));
      }
      for (const by of keyed) {
        fieldsAt(bare(by.expression) as ts.ElementAccessExpression)
          .flatMap((field) => known.get(holding(field)) ?? [])
          .forEach((list) => call(by, [...list, ...argumentsOf(by)]));
      }
      return { calls: [...found].flatMap(([node, lists]) =>
        lists.map((list) => [node, list] as const)), calledBack: backs };
    });
  /** Whether `one` stands before `other` in the source: by its file's path, then its place. */
  const first = (one: ts.Node, other: ts.Node): boolean => {
    const [mine, theirs] = [one.getSourceFile().fileName, other.getSourceFile().fileName];
    return mine < theirs || (mine === theirs && one.pos < other.pos);
  };
  /**
   * Each argument the calls in `files` pass `parameter` (`callers`), no spread before it, each
   * bound to the first parameter in the source it binds of those a read has asked (`binds`):
   * a finding's text, which the caps found never depend on.
   */
  const passed = solver.kind("passed", SEARCH, [] as readonly ts.Expression[], elements,
    (parameter: ts.ParameterDeclaration): readonly ts.Expression[] => {
      const index = argued(parameter.parent).indexOf(parameter);
      return parameter.dotDotDotToken !== undefined ? []
        : [...new Set(callers(parameter.parent).calls.flatMap(([, given]) => {
          const each = given[index];
          if (each === undefined || given.slice(0, index + 1).some((one) =>
            one !== undefined && ts.isSpreadElement(one))) {
            return [];
          }
          const prior = binds.get(each);
          if (prior === undefined || first(parameter, prior)) {
            binds.set(each, parameter);
          }
          return [each];
        }))];
    });
  /**
   * Read the declaration `at` a read resolves to: a parameter is a bound, so its default, each
   * call's argument to it (`printable(v, 128)`) and each value a later `=` gives it count,
   * wherever it was read; a destructured name's default counts as a parameter's does, and its
   * source's field is read (`const { most } = o`); a shorthand field (`{ max }`) is the name it
   * copies; any other declaration, the value it holds (`heldBy`); a class's or an interface's
   * field, each heir's field of that name too (`overriding`), and each object's field the
   * checker types by it (`typed`).
   */
  const declarationRead = (counted: boolean) => solver.kind(
    counted ? "declaration (counted)" : "declaration", READ, NONE, elements,
    (at: ts.Node): readonly ts.Node[] => {
      const found: ts.Node[] = [];
      for (const each of [...overriding(at), ...typed(at)]) {
        found.push(...declaration(each, counted));
      }
      if (!audits(at)) {
        given(at).steps.forEach((each) => found.push(...value(each, counted)));
      }
      if (ts.isParameter(at)) {
        [...at.initializer === undefined ? [] : [at.initializer], ...passed(at), ...heldBy(at)]
          .forEach((each) => found.push(...read(each, true)));
      } else if (ts.isBindingElement(at) && !given(at).running) {
        if (at.initializer !== undefined) {
          found.push(...value(at.initializer, true));
        }
        found.push(...source(at, counted));
        given(at).values.forEach((each) => found.push(...read(each, counted)));
      } else if (ts.isGetAccessorDeclaration(at)) {
        found.push(...returns(at, counted));
      } else if (ts.isShorthandPropertyAssignment(at)) {
        const held = checker.getShorthandAssignmentValueSymbol(at)?.valueDeclaration;
        if (held !== undefined && ours(held.getSourceFile())) {
          found.push(...declaration(held, counted));
        }
      } else {
        const values = heldBy(at);
        for (const each of values) {
          found.push(...read(each, counted && !values.some((other) => other !== each
            && ts.isExpression(other) && measure(other))));
        }
      }
      return [...new Set(found)];
    });
  const [declarationOut, declarationIn] = [declarationRead(false), declarationRead(true)];
  /** The literals the declaration `at` holds that count (`declarationRead`). */
  const declaration = (at: ts.Node, counted: boolean): readonly ts.Node[] =>
    (counted ? declarationIn : declarationOut)(at);
  /**
   * The literals the field or element a destructured name takes holds that count: an object
   * pattern's field of its type (`most` of `const { most } = o`, through `o`'s type; of a
   * parameter's `{ most }: { most?: number }`, each object its callers pass, `typed`), an array
   * pattern's element of the list a declaration holds (`a` of `const [a] = [64]`).
   */
  const source = (element: ts.BindingElement, counted: boolean): readonly ts.Node[] => {
    const pattern = element.parent;
    const found: ts.Node[] = [];
    if (ts.isObjectBindingPattern(pattern)) {
      const key = element.propertyName ?? element.name;
      const held = ts.isIdentifier(key) || ts.isStringLiteral(key) ? fieldOf(pattern, key.text)
        : undefined;
      if (held !== undefined && held !== element) {
        found.push(...declaration(held, counted));
      }
      for (const each of ts.isParameter(pattern.parent) ? passed(pattern.parent) : []) {
        const given = ts.isIdentifier(key) || ts.isStringLiteral(key)
          ? fieldOf(each, key.text) : undefined;
        if (given !== undefined) {
          found.push(...declaration(given, true));
        }
      }
    } else if (ts.isVariableDeclaration(pattern.parent)
               && pattern.parent.initializer !== undefined) {
      const list = bare(pattern.parent.initializer);
      const each = ts.isArrayLiteralExpression(list)
        ? list.elements[pattern.elements.indexOf(element)] : undefined;
      if (each !== undefined && !ts.isSpreadElement(each)) {
        found.push(...value(each, counted));
      }
    }
    return found;
  };
  /**
   * Whether `expression` is a measure: a size, a call's result, or a name holding one
   * (`measured`), through what carries it (its operands, a tree walked with its own list).
   */
  const measure = (expression: ts.Expression): boolean => {
    const pending = [expression];
    for (let each = pending.pop(); each !== undefined; each = pending.pop()) {
      const at = bare(each);
      const operands = carried(at);
      const held = ts.isIdentifier(at) ? checker.getSymbolAtLocation(at)?.valueDeclaration
        : undefined;
      if (ts.isPropertyAccessExpression(at) ? MEASURES.has(at.name.text)
          : ts.isCallExpression(at)
          || (operands.length === 0 && held !== undefined && measured(held))) {
        return true;
      }
      if (!ts.isPropertyAccessExpression(at)) {
        pending.push(...operands as ts.Expression[]);
      }
    }
    return false;
  };
  /**
   * Whether the declaration `held` holds a measure: a name's value is one (its initializer, or
   * a value an assignment gives it, a running name's change too: `bytes += chunk.length`); a
   * parameter's default, an argument a caller passes it (`passed`) or a value an assignment
   * gives it is one; or the library calls it back with an index of the list it is called on
   * (`INDEXES`: `index < 16` cuts the list as `slice(0, 16)` does), told by the library's own
   * name for the parameter of the function it is handed (`calledBack`), written in place or
   * not. A counter (`i++`, `at += 1`) is given no measure.
   */
  const measured = solver.kind("measured", SEARCH, false, truth, (held: ts.Node): boolean => {
    const fn = held.parent;
    return ts.isVariableDeclaration(held)
      ? [held.initializer, ...given(held).values].some((each) => each !== undefined
        && ts.isExpression(each) && measure(each))
      : ts.isParameter(held) && ([held.initializer, ...passed(held), ...given(held).values]
        .some((each) => each !== undefined && ts.isExpression(each) && measure(each))
        || callers(fn as ts.SignatureDeclaration).calledBack.some(([call, index, bound]) => {
          const slot = checker.getResolvedSignature(call)?.parameters[index];
          const library = slot?.valueDeclaration;
          const name = slot === undefined || library === undefined
            || ours(library.getSourceFile()) ? undefined
            : checker.getTypeOfSymbolAtLocation(slot, call).getCallSignatures()[0]
              ?.parameters[argued(fn as ts.SignatureDeclaration).indexOf(held) - bound]?.name;
          return INDEXES.has(name ?? "");
        }));
  });
  /**
   * The text a name or a call holds, where it holds one: a `const`'s initializer, or the one
   * value its function returns (`changedSql(where)`), each a text (`pieces` finds a string).
   */
  const held = (at: ts.Expression): ts.Expression | undefined => {
    const declaration = ts.isIdentifier(at) ? named(at) : undefined;
    const called = ts.isCallExpression(at) ? declared(at) : null;
    const returned = called === null ? [] : returnedValues(called);
    const text = declaration !== undefined && ts.isVariableDeclaration(declaration)
      && (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0
      ? declaration.initializer : returned.length === 1 ? returned[0] : undefined;
    return text !== undefined && pieces(text).some((each) => typeof each === "string")
      ? text : undefined;
  };
  /**
   * A text's parts as written (`parts`), each value that holds a text (`held`) read in its
   * place: a pattern or a query built apart from where it is used (`new RegExp(SOURCE)`,
   * `${newest}` in a query, `exec(changedSql(where), ...)`); unknown (`undefined`) until each
   * text it holds is known, so a text that holds itself stays unknown, read as written
   * (`spelledOut`).
   */
  const spelled = solver.kind("spelled", SEARCH,
    undefined as (readonly [string | ts.Expression, ts.Node])[] | undefined,
    (answer) => answer === undefined ? [] : ["spelled", ...answer],
    (source: ts.Expression): (readonly [string | ts.Expression, ts.Node])[] | undefined => {
      const out: (readonly [string | ts.Expression, ts.Node])[] = [];
      for (const part of parts(source)) {
        const text = typeof part[0] === "string" ? undefined : held(bare(part[0]));
        const inner = text === undefined ? [part] : spelled(text);
        if (inner === undefined) {
          return undefined;
        }
        out.push(...inner);
      }
      return out;
    });
  /** A text's parts, each held text read in its place (`spelled`), or as written. */
  const spelledOut = (source: ts.Expression): (readonly [string | ts.Expression, ts.Node])[] =>
    spelled(source) ?? parts(source);
  /** The literals read where they count: the caps. */
  const caps = new Set<ts.Node>();
  /** Read `node` where a value bounds: each literal its value holds that counts is a cap. */
  const bounds = (node: ts.Node, counted: boolean): void => {
    value(node, counted).forEach((each) => caps.add(each));
  };
  /** Each argument bound to a query's `LIMIT ?`, or joined in as its count: how it bounds. */
  const limited = new Set<ts.Node>();
  /** Each figure a query's text spells as a bound, by the node that spells it, read once. */
  const queried = new Map<ts.Node, Map<number, Omit<Literal, "file" | "line">>>();
  /**
   * Read the query `call` runs, if it runs one: the SQL of `exec`'s first argument, its others
   * bound to its `?`s in order, or of the statement `prepare` made of it, bound by a call of
   * one of its `BINDS` (`page.all(after, limit)`). A `LIMIT`'s count bounds the rows a read
   * returns, as a cut's end bounds a value: a figure (`LIMIT 256`) is a cap, and the value bound
   * to its `?`, counted from the end so a spread or a `?` in a value joined in before it moves
   * nothing, or joined in as its count, is read as one (`value`). A figure an order with a
   * function's result or a subquery spells is a cap too (`QUERY_ORDER`).
   */
  const query = (call: ts.CallExpression): void => {
    const callee = call.expression;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
    const object = ts.isPropertyAccessExpression(callee) ? bare(callee.expression) : undefined;
    const holder = object !== undefined && ts.isIdentifier(object) ? named(object) : undefined;
    const made = object !== undefined && ts.isCallExpression(object) ? object
      : holder !== undefined && ts.isVariableDeclaration(holder) && holder.initializer
        ? bare(holder.initializer) : undefined;
    const prepared = name !== undefined && BINDS.has(name) && made !== undefined
      && ts.isCallExpression(made) && ts.isPropertyAccessExpression(made.expression)
      && PREPARES.has(made.expression.name.text) ? made.arguments[0] : undefined;
    const text = prepared ?? (name !== undefined && QUERIES.has(name)
      ? argumentsOf(call)[0] : undefined);
    if (text === undefined) {
      return;
    }
    const bound = prepared === undefined ? argumentsOf(call).slice(1) : argumentsOf(call);
    const written = spelledOut(text);
    const starts: number[] = [];
    let sql = "";
    for (const [part] of written) {
      starts.push(sql.length);
      sql += typeof part === "string" ? part : HOLE;
    }
    /** The part `offset` of `sql` is in. */
    const partAt = (offset: number) => starts.findLastIndex((start) => start <= offset);
    /** Record `figure`, at `offset`, as a cap the part's node spells. */
    const cap = (figure: string, offset: number, how: string): void => {
      const [, node] = written[partAt(offset)]!;
      const at = offset - starts[partAt(offset)]!;
      if (Number(figure) >= 2 && !queried.get(node)?.has(at)) {
        queried.set(node, (queried.get(node) ?? new Map()).set(at, { figure, how }));
      }
    };
    for (const match of sql.matchAll(LIMIT)) {
      const count = match[1]!;
      const offset = match.indices![1]![0];
      if (count === HOLE) {
        const [joined] = written[partAt(offset)]!;
        limited.add(joined as ts.Expression);
        bounds(joined as ts.Node, true);
      } else if (count !== "?") {
        cap(count, offset, `limits a query's rows (${match[0]})`);
      } else {
        const after = sql.slice(offset + 1);
        const at = bound.length - 1 - (after.match(/\?/g) ?? []).length;
        if (after.includes(HOLE) || /\?\d/.test(sql) || at < 0
            || bound.slice(at).some(ts.isSpreadElement)) {
          throw new Error(`${call.getSourceFile().fileName}: a query's LIMIT ? whose value ` +
                          `the guard cannot tell: ${call.getText().slice(0, 120)}`);
        }
        limited.add(bound[at]!);
        bounds(bound[at]!, true);
      }
    }
    for (const match of sql.matchAll(QUERY_ORDER)) {
      match.slice(1).forEach((figure, i) => {
        if (figure !== undefined && figure !== "?") {
          cap(figure, match.indices![i + 1]![0],
              "is compared in a query with a function's result or a subquery");
        }
      });
    }
  };
  /** The places a value bounds in `source`, each operand read down from there. */
  const placesIn = (source: ts.SourceFile): void => {
    const visit = (node: ts.Node): void => {
      if (ts.isBinaryExpression(node) && ORDERS.has(node.operatorToken.kind)) {
        bounds(node.left, measure(node.right));
        bounds(node.right, measure(node.left));
      } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const callee = node.expression;
        const cut = ts.isPropertyAccessExpression(callee) && CUTS.has(callee.name.text)
          ? argumentsOf(node)[1] : undefined;
        if (cut !== undefined) {
          bounds(cut, true);
        }
        if (CLAMPS.has(callee.getText())) {
          const clamped = argumentsOf(node);
          clamped.forEach((each) => bounds(each, clamped.some((other) => other !== each
                                                                     && measure(other))));
        }
        if (ts.isCallExpression(node)) {
          query(node);
        }
      }
      if (ts.isExpression(node) && ((ts.isTemplateSpan(node.parent)
                                     && node.parent.expression === node) || joins(node.parent))
          && quantified(node) !== null) {
        bounds(node, true);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  };
  /** How the cap `node` bounds, where its value (`climbed`) stands. */
  const describe = (node: ts.Node): string => {
    const at = climbed(node);
    const parent = at.parent;
    if (limited.has(at)) {
      return "limits a query's rows (LIMIT ?)";
    }
    if (ts.isBinaryExpression(parent) && ORDERS.has(parent.operatorToken.kind)) {
      const other = parent.left === at ? parent.right : parent.left;
      return `is compared with ${other.getText().replace(/\s+/g, " ")}`;
    }
    if ((ts.isCallExpression(parent) || ts.isNewExpression(parent))
        && argumentsOf(parent).includes(at as ts.Expression)) {
      const callee = parent.expression;
      const index = argumentsOf(parent).indexOf(at as ts.Expression);
      if (ts.isPropertyAccessExpression(callee) && CUTS.has(callee.name.text) && index === 1) {
        return `ends a cut (${callee.name.text})`;
      }
      if (CLAMPS.has(callee.getText())) {
        return `clamps (${callee.getText()})`;
      }
      if (ts.isPropertyAccessExpression(callee) && Object.hasOwn(ADDS, callee.name.text)
          && !binds.has(at as ts.Expression)) {
        return `is added to ${ending(callee.expression)}, a bound`;
      }
    }
    const parameter = binds.get(at as ts.Expression);
    if (parameter !== undefined) {
      return `binds ${nameOf(parameter.parent)}'s bound ${parameter.name.getText()}`;
    }
    if (ts.isReturnStatement(parent) || (ts.isArrowFunction(parent) && parent.body === at)) {
      let returner: ts.Node = parent;
      while (!ts.isFunctionLike(returner)) {
        returner = returner.parent;
      }
      return `is returned by ${nameOf(returner)}, a bound`;
    }
    const quantifier = ts.isTemplateSpan(parent) || joins(parent) ? quantified(at) : null;
    if (quantifier !== null) {
      return `bounds a quantifier ${quantifier[0]}${at.getText()}${quantifier[1]}`
        .replaceAll(HOLE, "\u2026");
    }
    let slot = at;
    while (ts.isArrayLiteralExpression(slot.parent) || wraps(slot.parent, slot)) {
      slot = slot.parent;
    }
    const holder = slot.parent;
    const record = binds.get(slot as ts.Expression);
    if (record !== undefined) {
      return `binds ${nameOf(record.parent)}'s bound ${record.name.getText()}`;
    }
    const assigned = ts.isBinaryExpression(slot) ? slot
      : ts.isBinaryExpression(holder) && holder.right === slot ? holder : undefined;
    if (assigned !== undefined && (STEPS.has(assigned.operatorToken.kind)
                                   || assigned.operatorToken.kind === ts.SyntaxKind.EqualsToken)) {
      const target = named(bare(assigned.left));
      const steps = target !== undefined && assignment(assigned.left, target).step !== undefined;
      return `${steps ? "steps" : "is held by"} ${ending(assigned.left) ?? assigned.left.getText()}`
        + ", a bound";
    }
    if ((ts.isParameter(holder) || ts.isBindingElement(holder)) && holder.initializer === slot) {
      return `is the default of ${holder.name.getText()}, a bound`;
    }
    if (ts.isExportAssignment(holder)) {
      return "is the default export, a bound";
    }
    if ((ts.isVariableDeclaration(holder) || ts.isPropertyDeclaration(holder)
         || ts.isPropertyAssignment(holder) || ts.isEnumMember(holder))
        && holder.initializer === slot) {
      return `is held by ${holder.name.getText()}, a bound`;
    }
    throw new Error(`${node.getSourceFile().fileName}: a cap the net read where no rule ` +
                    `describes it: ${holder.getText()}`);
  };
  /**
   * A pattern's text: a literal's, or `RegExp`'s first argument's as written (`spelled`, a
   * `const` holding it read in its place), each value joined in a hole.
   */
  const pattern = (node: ts.Node): string[] => {
    if (ts.isRegularExpressionLiteral(node)) {
      return [node.text];
    }
    const source = (ts.isNewExpression(node) || ts.isCallExpression(node))
      && node.expression.getText() === "RegExp" ? node.arguments?.[0] : undefined;
    return source === undefined ? [] : [joined(spelledOut(source).map(([part]) => part))];
  };
  /**
   * Each file's number literals of 2 or more in decimal, with no minus before them, its texts,
   * and each pattern's quantifier bound, walked once in order: a read keeps the literals the
   * caps hold and the figures a query read in a text (`queried`).
   */
  const marks = sources.map(([file, source]) => {
    const line = (node: ts.Node) =>
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const marked: (ts.NumericLiteral | ts.StringLiteralLike | ts.TemplateLiteralToken
                   | Literal)[] = [];
    const visit = (node: ts.Node): void => {
      const figure = ts.isNumericLiteral(node) ? node.getText(source) : "";
      if (ts.isNumericLiteral(node) && !BITS.test(figure)
          && Number(figure.replaceAll("_", "")) >= 2
          && !(ts.isPrefixUnaryExpression(node.parent)
               && node.parent.operator === ts.SyntaxKind.MinusToken)) {
        marked.push(node);
      } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
        marked.push(node);
      }
      for (const text of pattern(node)) {
        for (const match of text.matchAll(QUANTIFIER)) {
          for (const bound of [match[1]!, match[2]!].filter((each) => Number(each) >= 2)) {
            marked.push({ file, line: line(node), figure: bound,
                          how: `bounds a quantifier ${match[0].replaceAll(HOLE, "\u2026")}` });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return [file, source, line, marked] as const;
  });
  /** The files whose places a read read. */
  const placed = new Set<string>();
  return (read) => {
    for (const [file, source] of sources) {
      if (read.has(file) && !placed.has(file)) {
        placed.add(file);
        placesIn(source);
      }
    }
    return marks.flatMap(([file, source, line, marked]) => marked.flatMap((each) =>
      !("kind" in each) ? [each]
      : !ts.isNumericLiteral(each)
        ? [...queried.get(each)?.values() ?? []].map((one) => ({ file, line: line(each), ...one }))
      : caps.has(each) ? [{ file, line: line(each), figure: each.getText(source),
                            how: describe(each) }]
      : []));
  };
}

/**
 * The branches that owe literals, as a message names them; with none, that owing a cap also
 * needs its branch put in `LITERALS`.
 */
function owers(branches: readonly string[]): string {
  return branches.length > 0 ? branches.join(", ")
    : "a branch put in LITERALS, which names none now";
}

/**
 * Each literal cap of `found` in no file an unticked owed line of a `LITERALS` branch names
 * (`owed`, by `owedBranches`), each `LITERALS` branch no unticked owed line owes, each source
 * file more than one branch owes (its slice could finish with the file's caps left), and each
 * file of `sources` (the source the net read) such a line names that holds no literal cap: a
 * stale excuse, or a path the line names for another reason (where widths should go), which
 * would excuse a cap written there next.
 */
function unnamedCaps(found: readonly Literal[], owed: ReadonlyMap<string, ReadonlySet<string>>,
                     sources: ReadonlySet<string>,
                     branches: readonly string[]): string[] {
  const files = new Set(branches.flatMap((branch) => [...owed.get(branch) ?? []]));
  const holding = new Set(found.map((each) => each.file));
  const owing = (file: string) => branches.filter((branch) => owed.get(branch)?.has(file));
  return [
    ...branches.filter((branch) => !owed.has(branch)).map((branch) =>
      `LITERALS names ${branch}, which no unticked owed line owes: take it out`),
    ...[...files].filter((file) => sources.has(file) && owing(file).length > 1).sort()
      .map((file) => `platform/${file}: open owed lines of ${owing(file).join(", ")} each name ` +
        "it: owe it on one, and name it on the others without a code span"),
    ...[...files].filter((file) => sources.has(file) && !holding.has(file)).sort().map((file) =>
      `platform/${file}: an open owed line of ${owing(file).join(", ")} names it, but it holds ` +
      "no literal cap: take " +
      "it off the line, or write the line so no code span names it"),
    ...found.filter((each) => !files.has(each.file)).map((each) =>
      `platform/${each.file}:${each.line}: ${each.figure} ${each.how}: name it, a constant ` +
      "the limits audit ties or lists as no cap, or owe its file on an unticked owed line of " +
      owers(branches)),
  ];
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
 * where no key path is `name`. `.` names the whole document, and a number at its root.
 */
function jsonNumbers(document: unknown, name: string): (readonly [string, number])[] | null {
  const want = name === "." ? [] : name.split(".");
  const found: (readonly [string, number])[] = [];
  let named = false;
  const under = (value: unknown, path: readonly string[]): void => {
    if (typeof value === "number") {
      found.push([path.join(".") || ".", value]);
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
 * Every number in each JSON file the guard reads (`jsonFiles`), by its key path
 * (`cli.definition.instructions.max_bytes`), at the line of its last key (each key found on
 * from the one before it).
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
        found.push({ file, name: path.join(".") || ".", value, line });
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
  /** Its Where cell, and every file it names. */
  readonly where: string;
  readonly files: readonly string[];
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
}

/** A class or kind bullet: `- **technical ceiling**: ...`. */
const BULLET = /^- \*\*([a-z][a-z ]*)\*\*/;

/**
 * The prefixes of a branch that names a fix, as `scripts/review_checks.py` `FIX_BRANCH`
 * holds them for an owed line and a commitments row (a test holds the two equal).
 */
const FIX_PREFIXES = "untangle|fix|process|land";
/** A row's class when what it holds is no Fact 15 kind yet: the branch that fixes it. */
const OWED_CLASS = new RegExp(`^none \\(owed to \`((?:${FIX_PREFIXES})/[\\w./-]+)\`\\)$`);

/**
 * The kinds of a bound that is no number in our source, each with what its row names and the
 * class the kind fixes, where it says whose bound it is (null where it does not: how a figure
 * is known, a behaviour of any class): a row opens its Where cell `none in source (<kind>,
 * <what>): `. The audit points here.
 */
const NONE_IN_SOURCE: Readonly<Record<string, { readonly names: string;
                                                readonly cls: string | null }>> = Object.freeze({
  vendor: { names: "a vendor's own bound, the vendor named", cls: "vendor limit" },
  measured: { names: "a figure measured, what it was measured on", cls: null },
  standard: { names: "a standard's bound, the standard named", cls: "technical ceiling" },
  behaviour: { names: "a behaviour that holds no number: a queue, an off default", cls: null },
});
const NONE_HEAD = /^none in source\b/;
const NONE_DECLARED = /^none in source \(([a-z]+), ([^()]*[^\s()][^()]*)\): \S/;

/**
 * A row whose bound is a literal owed its name opens its Where cell so, and an owed line of a
 * `LITERALS` branch names each file the cell names.
 */
const LITERAL_HEAD = /^a literal, owed its name: /;
/**
 * The branches that owe a literal its name: a row's literal, or a literal cap the guard finds
 * (`unnamedCaps`), passes while an unticked owed line of one names its file. Each goes when its
 * last line is ticked.
 */
const LITERALS: readonly string[] = Object.freeze([]);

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
      const every: string[] = [];
      let files: readonly string[] = [];
      for (const span of spans(cells[0]!)) {
        if (PATH.test(span)) {
          files = expand(span);
          every.push(...files);
        } else if (NAME.test(span) && files.length > 0) {
          names.push(...files.map((file) => [file, span] as const));
        } else if (/^[A-Z][A-Z0-9_]*(?:\.\w+)?$/.test(span)) {
          loose.push(span);
        }
      }
      rows.push({ line: i + 1, value: cells[1]!, cls: cells[4]!, names, loose,
                  where: cells[0]!, files: every });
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
  return { rows, notCaps, classes, kinds };
}

/** A unit a named figure may write: a time, a binary size, or a share. */
type Kind = "time" | "binary" | "decimal" | "share";

/** Each unit a named figure may write: its spelling, its size (a time's in ms), its kind. */
const UNITS: readonly (readonly [RegExp, number, Kind])[] = [
  [/^ms$/, 1, "time"], [/^(?:s|seconds?)$/, 1_000, "time"],
  [/^(?:minutes?|min)$/, 60_000, "time"], [/^hours?$/, 3_600_000, "time"],
  [/^days?$/, 86_400_000, "time"], [/^weeks?$/, 604_800_000, "time"],
  [/^KiB?$/, 2 ** 10, "binary"], [/^MiB?$/, 2 ** 20, "binary"], [/^GiB?$/, 2 ** 30, "binary"],
  [/^TiB?$/, 2 ** 40, "binary"], [/^PiB?$/, 2 ** 50, "binary"], [/^GB$/, 1e9, "decimal"],
  [/^%$/, 1, "share"],
];

/** The unit `spelled` writes, or undefined for none of them. */
const unitNamed = (spelled: string | null) =>
  spelled === null ? undefined : UNITS.find(([unit]) => unit.test(spelled));

/**
 * The unit `name` says, by the nearest of its parts, from the last, that says one (so
 * `batchWindowS.low` and `retention_days.0` are times): seconds (`_S`, `...S`, a JSON key's
 * `_s`, `s`, `_seconds`), milliseconds (`_MS`, `...Ms`, `_ms`, `ms`), days, or a share (`_SHARE`,
 * `...Share`, `_share`, in percent); or null, where a marker may declare one (`@minutes`, `@%`).
 */
function unitOf(name: string): string | null {
  for (const part of name.split(".").reverse()) {
    const unit = /^(?:ms|.*(?:_MS|[a-z]Ms|_ms))$/.test(part) ? "ms"
      : /^(?:s|.*(?:_S|[a-z]S|_s|_seconds|[a-z]Seconds))$/.test(part) ? "s"
      : /(?:_DAYS|[a-z]Days|_days)$/.test(part) ? "days"
      : /^(?:share|SHARE|.*(?:_SHARE|[a-z]Share|_share))$/.test(part) ? "%" : null;
    if (unit !== null) {
      return unit;
    }
  }
  return null;
}

/**
 * A figure's number: grouped (`16,384`) or not, ending at neither a digit nor a separator before
 * one, so `16,0000` and `1,2345` are no figure.
 */
const NUMBER = "-?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?!\\d|[,.]\\d)";

/**
 * A named figure: its marker (`<!--NAME-->`, hidden where the audit is rendered), then the
 * figure just after it, and the word after it, a unit or none.
 */
const FIGURE = new RegExp(`<!--\\s*([^>]*?)\\s*-->(${NUMBER})(?:\\s?(%)|\\s?([A-Za-z]+)\\b)?`,
                          "g");

/** A marker that stands before no figure. */
const BARE = new RegExp(`<!--\\s*([^>]*?)\\s*-->(?!${NUMBER})`, "g");

/**
 * One figure a Value cell names: the names (each with the unit its marker declares, for a name
 * that says none: `DAYS_KEPT@days`), a declared rounding, the figure and its unit.
 */
interface Named {
  readonly names: readonly string[];
  readonly round: number | null;
  readonly figure: string;
  readonly unit: string | null;
}

/** The figures `cell` names, and each marker in it that stands before no figure. */
function named(cell: string): { figures: Named[]; bare: string[] } {
  const figures = [...cell.matchAll(FIGURE)].map((match) => {
    const words = match[1]!.split(/\s+/);
    const round = /^~(\d)$/.exec(words.at(-1)!);
    const unit = match[3] ?? (unitNamed(match[4] ?? null) === undefined ? null : match[4]!);
    return { names: round === null ? words : words.slice(0, -1),
             round: round === null ? null : Number(round[1]), figure: match[2]!, unit };
  });
  return { figures, bare: [...cell.matchAll(BARE)].map((match) => match[1]!) };
}

/** `value` as the audit writes it: grouped, every digit, or to `round` places where declared. */
function render(value: number, round: number | null): string {
  return value.toLocaleString("en-US", round === null ? { maximumFractionDigits: 20 }
    : { minimumFractionDigits: round, maximumFractionDigits: round });
}

/**
 * What a figure in `unit` reads for `value`, `name`'s; it throws where it cannot: a time
 * (`unitOf`, or its marker's `declared` unit) is written in a time unit, and nothing else is; a
 * share as a percentage, and nothing else; any other number bare or in a binary unit (`4 MiB`).
 */
function expected(name: string, value: number, unit: string | null, round: number | null,
                  declared: string | null): string {
  const own = unitOf(name);
  const said = unitNamed(declared);
  if (declared !== null && (said === undefined || said[2] === "binary"
                           || said[2] === "decimal" || own !== null)) {
    throw new Error(`${name}: @${declared} declares ` + (own === null
      ? "no time unit or share" : "a unit its name already says"));
  }
  const [, base, kind] = unitNamed(own) ?? said ?? [null, 1, null];
  const [, size, written] = unitNamed(unit) ?? [null, 1, null];
  if (kind === "time" && written !== "time") {
    throw new Error(`${name} is a time: write its figure in a time unit (ms, s, minutes, ` +
                    "hours, days)");
  }
  if (kind !== "time" && written === "time") {
    throw new Error(`${name} says no time unit, so its figure takes none, or its marker ` +
                    "declares one (`@minutes`)");
  }
  if (kind !== "share" && written === "share") {
    throw new Error(`${name} is no share, so its figure takes no %, or its marker declares ` +
                    "it one (`@%`)");
  }
  if (kind === "share" && written !== "share") {
    throw new Error(`${name} is a share: write its figure as a percentage (\`%\`)`);
  }
  return render(value * (kind === "time" ? base : 1) / size, round);
}

/** How `value`, `name`'s, is written where no unit is chosen: s or ms for a time, else bare. */
function plainly(name: string, value: number): string {
  const unit = unitOf(name);
  const [, base, kind] = unitNamed(unit) ?? [null, 1, null];
  return kind === "share" ? `${render(value, null)}%` : kind !== "time" ? render(value, null)
    : base === 1 ? `${render(value, null)} ms` : `${render(value * base / 1_000, null)} s`;
}

/**
 * Every way `findings` and `audit` disagree, `modules` resolving what the rows name, and each
 * owed class's branch held to `owed`, the branches unticked owed lines name; a literal owed its
 * name, to an owed line of one of `literals`.
 */
function problems(found: readonly Finding[], audit: Audit, modules: Modules,
                  configs: ReadonlySet<string>,
                  owed: ReadonlyMap<string, ReadonlySet<string>>,
                  literals: readonly string[]): string[] {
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
  const out: string[] = Object.entries(NONE_IN_SOURCE)
    .filter(([, kind]) => kind.cls !== null && !audit.classes.has(kind.cls))
    .map(([name, kind]) => `NONE_IN_SOURCE's ${name} fixes the class "${kind.cls}", none of ` +
         "the audit's classes: name it as the audit does");
  /** The constants `each` renames, in turn (`maxRequest: CARD_REQUEST_MAX`). */
  const renamed = (each: Finding, within: ReadonlySet<Finding> = new Set([each])): Finding[] => {
    const next = each.of === undefined ? undefined : byKey.get(key(...each.of));
    return next === undefined || within.has(next) ? []
      : [next, ...renamed(next, new Set([...within, next]))];
  };
  /**
   * What `name` in `file` resolves to: the findings it names, from where they are defined, and
   * each constant one of them only renames; for a record's name `listing`, its fields but those
   * that only rename, which are their constants' (`REFUSALS`' `retryAfterS: ..._RETRY_S`).
   */
  const resolveGroups = (file: string, name: string, listing = false): Finding[][] => {
    const head = name.split(".")[0]!;
    const home = configs.has(file) ? file : modules.defined(file, head)?.[0] ?? file;
    const known = sources.has(home) || configs.has(home) ? found : outside(home);
    const one = known.find((each) => each.file === home && each.name === name);
    const hits = one !== undefined ? [one]
      : known.filter((each) => each.file === home && each.name.startsWith(`${name}.`)
                     && !(listing && each.of !== undefined));
    return hits.map((each) => [each, ...renamed(each)]);
  };
  const resolve = (file: string, name: string, listing = false): Finding[] =>
    resolveGroups(file, name, listing).flat();
  for (const row of audit.rows) {
    const before = out.length;
    /** Each number the row ties, with the constants it only renames: one figure names them. */
    const groups: Finding[][] = [];
    out.push(...row.loose.map((name) => `${at(row.line)}: names ${name} before any file`));
    const missing = [...new Set(row.files)].filter((file) => !configs.has(file)
                                                   && modules.text(file) === null);
    out.push(...missing.map((file) => `${at(row.line)}: ${file} is no file`));
    for (const [file, name] of row.names) {
      const script = extname(file) in KINDS;
      if (missing.includes(file) || (!script && !configs.has(file)
                                     && extname(file) !== ".json")) {
        continue;
      }
      if (extname(file) === ".json") {
        const numbers = jsonNumbers(JSON.parse(modules.text(file)!), name);
        if (numbers === null) {
          out.push(`${at(row.line)}: ${file} names no ${name}: correct or delete the row`);
        }
        groups.push(...(numbers ?? []).map(([path, value]) => [{ file, name: path, value,
                                                                  line: 0 }]));
        continue;
      }
      const hits = resolveGroups(file, name);
      const [head, ...rest] = name.split(".");
      const record = configs.has(file) ? null : modules.defined(file, head!);
      const own = configs.has(file) ? null : modules.defined(file, name);
      const field = record === null || rest.length === 0 ? undefined
        : rest.reduce<ts.Expression | undefined>((at, part) =>
          at === undefined ? undefined : fieldsOf(at).get(part), record[1]);
      const constant = (own !== null && !plain(own[1]))
        || (field !== undefined && !plain(field));
      if (hits.length === 0 && constant) {
        out.push(`${at(row.line)}: ${file} ${name}: cannot work out its number`);
      } else if (hits.length === 0 && (configs.has(file)
          || (rest.length > 0 ? own === null && field === undefined
            : !modules.module(file)!.names.has(head!)))) {
        out.push(`${at(row.line)}: ${file} names no ${name}: correct or delete the row`);
      }
      groups.push(...hits);
    }
    const unique: Finding[][] = [];
    for (const group of groups) {
      const keys = new Set(group.map((each) => key(each.file, each.name)));
      const joined = unique.filter((each) => each.some((member) =>
        keys.has(key(member.file, member.name))));
      const merged = [...new Map([...joined.flat(), ...group].map((each) =>
        [key(each.file, each.name), each])).values()];
      unique.splice(0, unique.length, ...unique.filter((each) => !joined.includes(each)), merged);
    }
    for (const member of unique.flat()) {
      tied.set(key(member.file, member.name), row.line);
    }
    for (const group of unique.filter((each) => each[0]!.value === null)) {
      out.push(`${at(row.line)}: ${group[0]!.file} ${group[0]!.name}: cannot work out its number`);
    }
    const { figures, bare } = named(row.value);
    out.push(...bare.map((names) => `${at(row.line)}: <!--${names}--> stands before no figure`));
    const shown = new Set<Finding[]>();
    for (const figure of figures) {
      for (const written of figure.names) {
        const [label, declared = null] = written.split("@", 2) as [string, string?];
        const [qualifier, name] = label.includes(":") ? label.split(":", 2) as [string, string]
          : [null, label];
        const matches = unique.filter((group) => group.some((member) => member.name === name
          && (qualifier === null || member.file === qualifier
              || member.file.endsWith(`/${qualifier}`))));
        if (matches.length !== 1) {
          out.push(`${at(row.line)}: <!--${written}--> names ` + (matches.length === 0
            ? "no number the row's Where cell ties"
            : `a number in more than one file (${matches.map((group) => group[0]!.file)
              .join(", ")}): name it as <!--file:${name}-->`));
          continue;
        }
        const group = matches[0]!;
        const member = group.find((each) => each.name === name)!;
        shown.add(group);
        if (member.value === null) {
          continue;
        }
        try {
          const reads = expected(member.name, member.value, figure.unit, figure.round,
                                 declared);
          if (reads !== figure.figure) {
            out.push(`${at(row.line)}: ${member.file} ${member.name} is ${member.value}, so ` +
                     `its figure reads ${reads}${figure.unit === null ? "" : ` ${figure.unit}`}` +
                     `, not ${figure.figure}`);
          }
        } catch (error) {
          out.push(`${at(row.line)}: ${member.file} ${(error as Error).message}`);
        }
      }
    }
    for (const group of unique.filter((each) => !shown.has(each) && each[0]!.value !== null)) {
      const [first] = group as [Finding];
      out.push(`${at(row.line)}: ${first.file} ${first.name} is ${first.value}, a figure the ` +
               `Value cell names nowhere: write it there as <!--${first.name}-->` +
               plainly(first.name, first.value!));
    }
    const branch = OWED_CLASS.exec(row.cls)?.[1];
    if (!audit.classes.has(row.cls) && branch === undefined) {
      out.push(`${at(row.line)}: the class "${row.cls}" is none of the audit's classes ` +
               `(${[...audit.classes].join(", ")}), nor "none (owed to \`<branch>\`)"`);
    } else if (branch !== undefined && !owed.has(branch)) {
      out.push(`${at(row.line)}: ${branch} is owed by no unticked owed line: give it one, or ` +
               "class the row");
    }
    // Every row ties a number, is owed, or declares none in source.
    const declared = NONE_DECLARED.exec(row.where);
    const literal = LITERAL_HEAD.test(row.where);
    const unowed = row.files.filter((file) =>
      !literals.some((branch) => owed.get(branch)?.has(file)));
    const ties = unique.map((group) => `${group[0]!.file} ${group[0]!.name}`).join(", ");
    const kind = declared !== null && Object.hasOwn(NONE_IN_SOURCE, declared[1]!)
      ? NONE_IN_SOURCE[declared[1]!]! : null;
    if (NONE_HEAD.test(row.where) && kind === null) {
      out.push(`${at(row.line)}: its declaration reads no "none in source (<kind>, <what>): ", ` +
               `a kind of ${Object.keys(NONE_IN_SOURCE).join(", ")}`);
    } else if (kind !== null && kind.cls !== null && kind.cls !== row.cls) {
      out.push(`${at(row.line)}: declares a ${declared![1]}'s bound none in source, so its ` +
               `class is "${kind.cls}", not "${row.cls}"`);
    } else if ((declared !== null || literal) && unique.length > 0) {
      out.push(`${at(row.line)}: declares ${literal ? "a literal owed its name" : "none in " +
               "source"}, but ties ${ties}`);
    } else if (literal && (row.files.length === 0 || unowed.length > 0)) {
      out.push(`${at(row.line)}: declares a literal owed its name, but no owed line of ` +
               `${owers(literals)} names ${unowed.join(", ") || "a file of it"}`);
    } else if (declared === null && !literal && unique.length === 0 && out.length === before) {
      out.push(`${at(row.line)}: ties no number: name its constant or key path, or declare ` +
               `"a literal, owed its name: " (its file on an owed line of a LITERALS branch) or ` +
               "\"none in source (<kind>, <what>): \"");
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
  const settled = (each: Finding | undefined,
                   within: ReadonlySet<Finding> = new Set()): boolean =>
    each !== undefined && !within.has(each) && (tied.has(key(each.file, each.name))
      || listed.has(key(each.file, each.name))
      || (each.of !== undefined
          && settled(byKey.get(key(...each.of)), new Set([...within, each]))));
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

/**
 * The platform control record, where Fact 15 puts the tier's limits: the deploy kit writes it
 * (this, the dark record, where none is held) and the Workers read it at run time, so no
 * Worker's or runner's source imports it.
 */
const CONTROL_RECORD = "deploy/control.json";

/**
 * Each JSON file the guard reads, by its path from `platform/`, with its text by `read`: the
 * sources' records, the contract's, the control record (`CONTROL_RECORD`), and every one a file
 * of `files` imports (a Worker's or runner's), but the engines' lock files and the migrations'
 * records.
 */
function jsonFiles(files: ReadonlyMap<string, string>,
                   read: Read = fromDisk): Map<string, string> {
  const records = [...treeFiles(["platform/sources/records", "platform/contract"])]
    .filter(([path]) => /^platform\/(?:sources\/records|contract)\/[^/]+\.json$/.test(path)
                        && !path.endsWith("/package.json"))
    .map(([path]) => path.replace(/^platform\//, ""))
    .concat(CONTROL_RECORD);
  const imported = [...files].flatMap(([file, text]) => parse(file, text).statements
    .flatMap((statement) => (ts.isImportDeclaration(statement)
      || ts.isExportDeclaration(statement)) && statement.moduleSpecifier !== undefined
      && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text.endsWith(".json")
      ? [posix.normalize(posix.join(posix.dirname(file), statement.moduleSpecifier.text))]
      : []))
    .filter((path) => !/(?:^|\/)(?:locks|migrations)\/|(?:^|\/)migrations\.json$/.test(path));
  return new Map([...new Set([...records, ...imported])].sort().flatMap((path) => {
    const text = read(path);
    return text === null ? [] : [[path, text] as const];
  }));
}

/**
 * The branches each unticked owed line of a decision file names (`review_checks.py`
 * `owed_items`: a `- [ ]` item with its wrapped lines), each with the code spans its items
 * name (the files a literal cap is owed in).
 */
function owedBranches(decisions: Iterable<string>): Map<string, Set<string>> {
  const items: { branches: string[]; spans: string[] }[] = [];
  for (const text of decisions) {
    let open: number | null = null;
    for (const line of text.split("\n")) {
      const item = /^(\s*)[-*+]\s+\[([ xX])\]\s+/.exec(line);
      const indent = line.length - line.trimStart().length;
      open = item !== null ? (item[2] === " " ? item[1]!.length : null)
        : open !== null && line.trim() !== "" && indent > open
          && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) ? open : null;
      if (open === null) {
        continue;
      }
      if (item !== null) {
        items.push({ branches: [], spans: [] });
      }
      items.at(-1)!.branches.push(...[...line.matchAll(
        new RegExp(`(?<![\\w/-])((?:${FIX_PREFIXES})/[\\w./-]*\\w)`, "g"))]
        .map((each) => each[1]!));
      items.at(-1)!.spans.push(...spans(line));
    }
  }
  const branches = new Map<string, Set<string>>();
  for (const { branches: named, spans: held } of items) {
    for (const branch of named) {
      branches.set(branch, new Set([...branches.get(branch) ?? [], ...held]));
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
               owed: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
               literals: readonly string[] = LITERALS): string[] {
  const modules = new Modules((file) => files.get(file) ?? json.get(file) ?? read(file));
  const found = [...sourceFindings([...files.keys()], modules), ...configFindings(configText),
                 ...jsonFindings(json)];
  return problems(found, readAudit(text), modules, new Set(configText.keys()), owed, literals);
}

/** The text of every decision log, where owed lines are. */
const decisions = (): string[] => [...treeFiles(["docs/decisions"])]
  .filter(([path]) => path.endsWith(".md")).map(([, text]) => text);

const fromDisk: Read = (file) => {
  const path = join(PLATFORM, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

describe("the limits guard", () => {
  it("finds no text in Worker and runner source spelling a constant its module reads",
     () => {
    const files = sources();
    const modules = new Modules((file) => files.get(file) ?? fromDisk(file));
    expect(spelledFigures([...files.keys()], modules)).toEqual([]);
  });

  it("finds a constant's figure copied into a refusal's text in the module that reads it, " +
     "directly, through a pattern built from it, a constant or a function's result it throws, " +
     "a function it refuses through, an answer of a refusing status, or any field of an " +
     "answer, in its unit or none, and nothing else", () => {
    const files = new Map([
      ["w/src/limits.ts", "export const WIDE_MAX = 4_096;\n" +
        "export function invalid(why: string) { return new Error(why); }\n"],
      ["w/src/a.ts", [
        "import { WIDE_MAX } from './limits';",
        "const NAME_MAX = 128;",
        "const NAME = new RegExp(`^.{1,${NAME_MAX}}$`);",
        "const SAID = 'a name is 1 to 128 code points';",
        "export function wide(v: string) {",
        "  if (v.length > WIDE_MAX) { throw new Error('at most 4,096 bytes, sha256 of 64-hex'); }",
        "}",
        "export function named(v: string) {",
        "  if (!NAME.test(v)) { throw new Error(`a name is 1 to 128 ${'x'}`); }",
        "}",
        "export function told(v: string) {",
        "  if (v.length > WIDE_MAX) { throw new Error(`at most ${WIDE_MAX} bytes, 1 or 4097`); }",
        "}",
        "export function nested(v: string[]) {",
        "  v.forEach((each) => { if (!each) { check.fail('a key is a 128-byte name'); } });",
        "  throw new Error(SAID);",
        "}",
        "export function other(v: string) { return v.length > 2 ? 'past 128 or 4096' : v; }",
        "export const query = 'SELECT name FROM t LIMIT 128';",
        "const done = spawn('mount', ['hidepid=128']); throw new Error(`${done.err}`);",
        "const said = (w: string) => `${w} is at most 128`; throw new Error(said('x'));",
        "function told(w: string) { if (w) { return 'at most 128 here'; } return w; }",
        "throw new Error(told('y'));",
        "export const answer = { refused: 'a name past 128', count: 'name 128 rows' };",
        "const shown = (w: string) => `${w} shows 128`; console.log(shown('z'));",
        "const KEPT_S = 2 * 86_400; const NEAR_SHARE = 80; const TWO = 2;",
        "export const told2 = { message: 'past 4 KiB', note: 'kept 2 days, 3 KiB or 2 MiB' };",
        "function refuse(name: string, what: string): never { " +
          "throw new Error(`${name}: ${what}`); }",
        "refuse('x', 'at most 128 here'); refuse('y', `at 80% of it`); refuse(`${TWO}`, 'y');",
        "import { invalid } from './limits'; throw invalid('past 4,096 bytes');",
        "plain(400, 'at most 128 bytes'); plain(200, 'took 128 bytes');",
      ].join("\n")],
    ]);
    const modules = new Modules((file) => files.get(file) ?? null);
    const spelled = (line: number, figure: string, name: string) => `w/src/a.ts:${line}: a ` +
      `text spells ${figure}, ${name}'s figure, which its module reads: write it as \${${name}}`;
    const united = (line: number, figure: string, name: string) => `w/src/a.ts:${line}: a ` +
      `text spells ${figure}, ${name}'s figure, which its module reads: write it from \${${name}}`;
    expect(spelledFigures(["w/src/a.ts"], modules)).toEqual([
      spelled(4, "128", "NAME_MAX"), spelled(6, "4,096", "WIDE_MAX"),
      spelled(9, "128", "NAME_MAX"), spelled(15, "128", "NAME_MAX"),
      spelled(21, "128", "NAME_MAX"), spelled(22, "128", "NAME_MAX"),
      spelled(24, "128", "NAME_MAX"), spelled(24, "128", "NAME_MAX"),
      united(27, "4 KiB", "WIDE_MAX"), united(27, "2 days", "KEPT_S"),
      spelled(29, "128", "NAME_MAX"), united(29, "80%", "NEAR_SHARE"),
      spelled(30, "4,096", "WIDE_MAX"), spelled(31, "128", "NAME_MAX"),
    ]);
  });

  // The net over Worker and runner source, built by the first test that reads it and read a
  // workspace a test, in path order, then whole: no test nears its budget
  // (`limits-guard-values.md`). A workspace's test leaves a stale excuse to the whole's.
  const tree = sources();
  let net: ((read: ReadonlySet<string>) => Literal[]) | undefined;
  const treeCaps = (read: ReadonlySet<string>) => (net ??= literalCaps(tree))(read);
  for (const workspace of [...new Set([...tree.keys()].map((file) => file.split("/")[0]!))]
    .sort()) {
    it(`finds no literal cap the places in ${workspace}'s source bound but those named, or ` +
       "owed by file on an unticked owed line of a branch that owes literals", () => {
      const read = [...tree.keys()].filter((file) => file.startsWith(`${workspace}/`));
      expect(unnamedCaps(treeCaps(new Set(read)), owedBranches(decisions()), new Set(),
                         LITERALS)).toEqual([]);
    });
  }

  it("finds no literal cap in Worker and runner source but those named, or owed by file on " +
     "an unticked owed line of a branch that owes literals", () => {
    expect(unnamedCaps(treeCaps(new Set(tree.keys())), owedBranches(decisions()),
                       new Set(tree.keys()), LITERALS))
      .toEqual([]);
  });

  it("finds a literal cap where it bounds a measure: a comparison with one, a cut's end, a " +
     "clamp, a quantifier's range, and a default or an argument of a parameter its function " +
     "bounds by, through the calls it passes it to, and a value a name or a field holds below a " +
     "module's top, wherever it is read, by any key its type admits, a call returns or an " +
     "object a type's field is given, a return beside no measure, a clamp of one, a value given " +
     "later or through a function value, a step; never a name, 0 or 1, a hex, octal or " +
     "binary spelling, an equality, an exact quantifier, or a code it compares", () => {
    const files = new Map([
      ["w/src/checks.ts", [
        "export function printable(value: string, max: number, what: string): string {",
        "  if ([...value].length > max) { throw new Error(what); }",
        "  return value;",
        "}",
        "export function status(code: number, text: string) { return { code, text }; }",
        "export function cut(value: string, room: number): string { return value.slice(0, room); }",
        "export function passes(value: string, most: number) { return printable(value, most, 'x'); }",
        "export const pattern = (max: number) => new RegExp(`^[a-z]{1,${max}}$`, 'u');",
        "export const joined = (max: number) => new RegExp('^[a-z]{1,' + max + '}$');",
        "export const short = (v: string, room: number) => v.slice(0, room - 1) + '…';",
        "export const fewer = (max: number) => new RegExp('^[a-z]{1,' + (max - 1) + '}$');",
        "export const twice = (max: number) => new RegExp(`^[a-z]{1,${max * 2}}$`);",
        "export const half = (v: string, max: number) => v.length > Math.floor(max / 2);",
        "export const under = (v: string, low: number) => -v.length < -low;",
        "export const pick = (v: string, max: number, wide: boolean) => v.length > (wide ? max : 8);",
        "export const cast = (v: string, max?: number) => v.length > (max as number)!;",
        "export const orElse = (v: string, max?: number) => v.length > (max ?? 99);",
        "export const plusOne = (v: string, max: number) => v.length > max + 1;",
        "export const hex = (n: number) => new RegExp(`^[0-9a-f]{${n}}$`);",
        "export const tail = (v: string, max: number) => v.length > max % 7;",
        "export const held = (v: string, max: number) => { const most = max - 1; return v.slice(0, most); };",
        "export class Clamp { constructor(readonly at: number, high: number) {",
        "  this.at = Math.min(at, high); } }",
      ].join("\n")],
      ["w/src/a.ts", [
        "import { Clamp, cast, cut, fewer, half, hex, joined, orElse, passes, pattern, pick, " +
          "plusOne, printable, held, short, status, tail, twice, under } from './checks.ts';",
        "const NAME_MAX = 128;",
        "export function a(value: string, items: string[], code: number, c: number) {",
        "  printable(value, NAME_MAX, 'named'); status(404, 'gone'); printable(value, 1, 'x');",
        "  printable(value, 128, 'a name');",
        "  cut(value, 80); passes(value, 64); new Clamp(1, 16);",
        "  pattern(32);",
        "  if (value.length > 256 || items.length >= 2) { return; }",
        "  if (value.length === 64 || value.length > 1 || code >= 400 || c < 55296) { return; }",
        "  const n = value.length; if (n <= 512) { return; }",
        "  value.slice(0, 16); value.slice(2); value.slice(0, 0x10); value.slice(4, 6);",
        "  Math.min(value.length, 1_024);",
        "  return /^[a-z]{1,32}$/.test(value) && /^[0-9a-f]{64}$/.test(value)",
        "    && /\\.{0,1}\\{1,8}/.test(value) && new RegExp('^x{2,}$').test(value);",
        "}",
        "export function b(value: string, max = 1024, mode = 0o600, status = 400) {",
        "  return value.length < max ? mode : status;",
        "}",
        "export function d({ most = 9, shown = 7 }: { most?: number; shown?: number }) {",
        "  return most > 0 ? shown : 0;",
        "}",
        "export function e(a: string, b: string, started: number, name: string) {",
        "  if (a.length + b.length > 4096 || Date.now() - started > 30_000) { return; }",
        "  if (a.length * 2 >= 9 || started + 1 > 5) { return; }",
        "  return new RegExp('^' + name + '-([0-9]{1,2})$');",
        "}",
        "export function f(v: string, n: number) {",
        "  joined(32); new RegExp('^[a-z]{1,' + 64 + '}$'); new RegExp(`^[a-z]{1,${48}}$`);",
        "  return new RegExp('^[a-z]{' + n + ',8}$').test(v) && new RegExp(`{${n},6}`).test(v)",
        "    && new RegExp('x{1,' + n + 'y}').test(v);",
        "}",
        "export function g(v: string, n: number) {",
        "  short(v, 80); fewer(65); twice(32); half(v, 200); under(v, 3);",
        "  pick(v, 40, true); cast(v, 50); orElse(v, 60); plusOne(v, 70); hex(64); tail(v, 90);",
        "  if (v.length > 64 - 1 || v.length % 10 > 3) { return v.slice(0, v.length - 3); }",
        "  if (v.length > 2 ** 10 || v.length >= 1 << 12 || v.length > (n & 255)) { return; }",
        "  if (v.length > (n && 30)) { return; }",
        "  return new RegExp('{1,' + (12 * 2) + '}{' + 64 + '}' + `{${n}}`).test(v);",
        "}",
        "export function h(v: string, items: string[]) {",
        "  const most = 4096; let bytes = 64; const wide = 64 * 1024; let grown = 8; const shown = 300;",
        "  if (v.length <= most || items.length > bytes || v.length > wide) { return shown; }",
        "  held(v, 120); grown = grown * 2; return v.length > grown ? 'long' : 'short';",
        "}",
      ].join("\n")],
      ["w/src/c.ts", [
        "const enum Width { Name = 128 }",
        "export class Box {",
        "  readonly #most = 512; wide = 2048; static readonly KEPT = 9; grown = 4; shown = 70;",
        "  fits(v: string) { this.grown += 1; return v.length <= this.#most && v.length < this.wide",
        "    && v.length < this.grown && v.length < Box.KEPT ? this.shown : 0; }",
        "}",
        "export function k(v: string, status: number, next: { bytes: number }) {",
        "  const o = { most: 300, code: 99 }; const code = 400; let a = 16; let b = 24;",
        "  [a] = [v.length]; ({ bytes: b } = next);",
        "  return v.length > o.most || status >= o.code || status >= code || v.length > a",
        "    || v.length > b || v.length <= Width.Name;",
        "}",
        "const { deep = 4096 } = {} as { deep?: number };",
        "export const shallow = (v: string) => v.length > deep;",
        "export default 8192;",
        "export const make = () => ({ cap: 640 });",
        "export const listed = (v: string) => { const caps = [128]; return v.length > caps[0]!; };",
        "export const typed = (v: string, o: { max: number }) => v.length > o.max;",
        "typed('', { max: 777 });",
        "export class Late { #max: number; constructor() { this.#max = 999; }",
        "  fits(v: string) { return v.length > this.#max; } }",
        "export const pack = (v: string, max: number) => { const o = { max }; return v.length > o.max; };",
        "pack('', 55);",
        "export const local = (v: string) => {",
        "  const { lim = 333 } = {} as { lim?: number }; return v.length > lim; };",
        "export class Fit { constructor(readonly max = 64, private readonly least: number) {}",
        "  ok(v: string) { return v.length <= this.max && v.length >= this.least; } }",
        "new Fit(undefined, 128);",
        "export const fits = (v: string) => { const enum W { N = 128 } enum P { Q = 96 }",
        "  class K { static readonly MOST = 256; static LEAST = 3; }",
        "  return v.length <= W.N && v.length < P.Q && v.length < K.MOST && v.length > K.LEAST; };",
        "export class Held { #o = { most: 300 }; fits(v: string) { return v.length <= this.#o.most; } }",
        "export class Top { static readonly R = { most: 77 }; fits(v: string) { return v.length <= Top.R.most; } }",
        "export class Limits { readonly name = 128; #caps = [160]; fits(v: string) { return v.length <= this.#caps[0]!; } }",
        "export const named = (v: string, l: Limits) => v.length <= l.name;",
        "export class Room { constructor(readonly most = 40, readonly least = 6) {} }",
        "new Room(48);",
        "export const roomy = (v: string, r: Room) => v.length > r.most || v.length < r.least;",
        "export const spread = (v: string) => { const o = { most: 72 }; const { most } = o; return v.length > most; };",
        "import own from './c.ts';",
        "export const big = (v: string) => v.length > own;",
        "import { printable as print } from './checks.ts';",
        "const say = print; export const said = (v: string) => say(v, 144, 'x') + print(v, 136, 'y');",
        "export class Wide extends Room { constructor() { super(56); } }",
      ].join("\n")],
      ["w/src/d.ts", [
        "import { Room } from './c.ts';",
        "import { printable } from './checks.ts';",
        "import * as dee from './d.ts';",
        "export const keyed = (v: string) => { const o = { most: 88, wide: 92 }; const key = 'wide'; return v.length > o['most'] || v.length > o[key]; };",
        "interface L { readonly name: number }",
        "export class Named implements L { readonly name = 120; }",
        "export const viaL = (v: string, l: L) => v.length > l.name;",
        "export class Base { readonly most: number = 1; }",
        "export class Over extends Base { override readonly most = 112; }",
        "export const viaBase = (v: string, b: Base) => v.length > b.most;",
        "export class Big extends Room {}",
        "new Big(52);",
        "const check = { strings: (v: string, max: number) => v.length > max };",
        "const { strings: texts } = check; texts('', 8);",
        "export function over(v: string, max: number): boolean;",
        "export function over(v: string): boolean;",
        "export function over(v: string, max = 30) { return v.length > max; }",
        "over('', 46);",
        "export const comma = (v: string) => { let x = 0; return v.length > (v.trim(), 54) || v.length > (x = 58); };",
        "export default 4040;",
        "export const viaNs = (v: string) => v.length > dee.default;",
        "export const apply = (f: (n: number) => boolean) => f(150); apply((n) => 'x'.length > n);",
        "export const called = (v: string) => printable.call(null, v, 160, 'x');",
        "export const indexed = (v: string, i: number) => { const caps = [170]; return v.length > caps[i]!; };",
        "export class Got { get most() { return 180; } fits(v: string) { return v.length > this.most; } }",
        "export const typedL = (v: string) => { const l: L = { name: 190 }; return viaL(v, l); };",
        "export class Deeper extends Over { override readonly most = 116; }",
        "export class Bigger extends Big {} new Bigger(62);",
        "const keyedCheck = { strings: (v: string, max: number) => v.length > max }; keyedCheck['strings']('', 12);",
        "export class Ctor { fits(v: string) { return v.length > this.most; } constructor(most: number); constructor(); constructor(readonly most = 24) {} } new Ctor(36);",
        "export const unionKey = (v: string, kind: 'shown' | 'lines') => { const pick = { shown: (s: string, n: number) => n, lines: (s: string, least: number) => s.length < least }; return pick[kind](v, 14); };",
        "export const wideKey = (v: string, name: string) => { const pick: Record<string, (s: string, n: number) => unknown> = { shown: (s, n) => n, wide: (s, max) => s.length > max }; return pick[name]!(v, 16); };",
        "export const unionRead = (v: string, k: 'a' | 'most') => { const o = { a: 1, most: 194, other: 222 }; return v.length > o[k]; };",
        "export const wideRead = (v: string, k: string) => { const o: Record<string, number> = { least: 0, most: 198 }; return v.length > o[k]!; };",
        "export const limited = (v: string) => v.length > limit(v) || v.length > measured(v); function limit(v: string) { if (v) { return 202; } return 206; } function measured(v: string) { if (v) { return v.trim().length; } return 210; }",
        "export const fitsAll = ({ most = 3 }: { most?: number }, v: string) => v.length > most; fitsAll({ most: 214 }, '');",
        "export function loose({ least = 2 } = {}, v = '') { return v.length < least; } loose({ least: 218 });",
        "export const listedCheck = (v: string, i: number) => { const fits = [printable]; return fits[i]!(v, 226, 'x'); };",
        "export const typedClasses = (v: string) => { const b: Base = { most: 234 }; const r: Room = { most: 238, least: 7 }; return viaBase(v, b) || v.length > r.most; };",
        "const SOME = 242; export const named = (v: string, w: boolean) => v.length > ifs(w) || v.length > either(w); function ifs(w: boolean) { if (w) { return SOME; } return 246; } function either(w: boolean) { return w ? SOME : 250; }",
        "export const sized = (v: string, w: boolean) => v.length > ifSize(v, w) || v.length > eitherSize(v, w); function ifSize(v: string, w: boolean) { if (w) { return v.length; } return 254; } function eitherSize(v: string, w: boolean) { return w ? v.length : 258; }",
        "export const clamped = (v: string, at: number, high: number) => Math.min(v.length, high) + Math.max(at, 262); clamped('', 0, 266);",
        "export const best = (v: string, seen: Map<string, number>, o: { size: number }) => { seen.set(v, Math.max(seen.get(v) ?? 0, 270)); o.size = Math.max(o.size, 274); return Math.max(v.length, 278); };",
        "export class Saturating { bytes = 0; tries = new Map<string, number>(); add(chunk: Uint8Array, ip: string) { this.bytes = Math.min(this.bytes + chunk.byteLength, 65_536); this.tries.set(ip, Math.min((this.tries.get(ip) ?? 0) + 1, 5)); } }",
        "export const local = (v: string, w: boolean) => v.length > localSize(v, w) || v.length > localNamed(w); function localSize(v: string, w: boolean) { const x = w ? v.length : 282; return x; } function localNamed(w: boolean) { const y = w ? SOME : 286; return y; }",
      ].join("\n")],
      ["w/src/e.ts", [
        "import fits from './e.ts';",
        "export default (v: string, max: number) => v.length > max;",
        "fits('', 132);",
      ].join("\n")],
      ["w/src/f.ts", [
        "import { printable } from './checks.ts';",
        "export const firsts = (tags: string[]) => tags.filter((_, index) => index < 300);",
        "export const values = (n: number[]) => n.filter((each) => each < 302);",
        "export const lets = (v: string, w: boolean) => {",
        "  let room = v.length; if (w) { room = v.trim().length; } return room < 304; };",
        "export const counted = (v: string) => { for (let i = 0; i < 306; i++) { v.trim(); } };",
        "export const summed = (parts: string[]) => {",
        "  let bytes = 0; for (const p of parts) { bytes += p.length; } return bytes > 308; };",
        "const over = (n: number) => n > 310; over('x'.length);",
        "const isError = (status: number) => status >= 400; isError(new Response().status);",
        "const most = (n: number) => Math.min(n, 312); most('x'.length);",
        "function maker(): (v: string, max: number) => boolean {",
        "  return (v, max) => v.length > max; }",
        "maker()('', 314); const made = maker(); made('', 316);",
        "interface Fits { fits(v: string, max: number): boolean }",
        "export class Fitter implements Fits {",
        "  fits(v: string, max: number) { return v.length > max; } }",
        "export const viaFits = (f: Fits) => f.fits('', 318);",
        "interface Told { readonly agentsAt: (epoch: number, most: number) => string[] }",
        "export const told = (o: Told) => o.agentsAt(1, 320);",
        "told({ agentsAt: (epoch, most) => ['x'].slice(0, most) });",
        "export const applied = () => printable.apply(null, ['', 322, 'x']);",
        "const bound = printable.bind(null, ''); bound(324, 'x');",
        "const tag = (texts: TemplateStringsArray, max: number) => texts.length > max;",
        "tag`a${326}`;",
        "const apply2 = (f: (n: number) => boolean) => f(328);",
        "const big = (n: number) => 'x'.length > n; const small = (n: number) => n > 0;",
        "export const chosen = (w: boolean) => apply2(w ? big : small);",
        "const apply3 = (f: (n: number) => boolean) => f(330);",
        "const table = { wide: (n: number) => 'x'.length > n };",
        "export const keyedRun = (k: 'wide') => apply3(table[k]);",
        "export const later = (v: string, w: boolean) => {",
        "  let lim = 332; if (w) { lim = 334; } return v.length > lim; };",
        "export const either = (v: string, w: boolean) => {",
        "  let lim = 336; if (w) { lim = v.length; } return v.length > lim; };",
        "export const pushed = (v: string) => {",
        "  const caps: number[] = []; caps.push(338); return v.length > caps[0]!; };",
        "export const merged = (v: string) => {",
        "  const o: { most?: number } = {}; Object.assign(o, { most: 342 });",
        "  return v.length > o.most!; };",
        "export const set = (v: string) => {",
        "  const slots = [0]; slots[0] = 344; return v.length > slots[0]!; };",
        "const firstOf = (v: string, caps: number[]) => v.length > caps[0]!; firstOf('', [346]);",
        "const mostOf = (v: string, caps: Record<string, number>, k: string) =>",
        "  v.length > caps[k]!;",
        "mostOf('', { least: 0, most: 350 }, 'most');",
        "export const paged = (chunks: string[]) => {",
        "  for (let first = 0; first < chunks.length; first += 352) { chunks.slice(first); } };",
        "export const back = (v: string) => {",
        "  let left = v.length; while (left > v.trim().length) { left = left - 354; }",
        "  let n = 0; for (; n < 3; n += 356) { v.trim(); } };",
        "export const added = (v: string, w: number) => {",
        "  let x = 0; x = 2 + x; x = x + w; return v.length > x || v.length > (x += 358); };",
        "const scan = (s: string, at = 0) => { for (; at < s.length; at += 360) { s.trim(); } };",
        "export const unpacked = (o: { at: number }, s: string) => {",
        "  let { at } = o; while (at < s.length) { at += 362; } };",
        "const firstTags = (_: string, index: number) => index < 364;",
        "export const firsts2 = (tags: string[]) => tags.filter(firstTags);",
        "function firstTwo(_: string, index: number) { return index < 366; }",
        "export const firsts3 = (tags: string[]) => tags.filter(firstTwo);",
        "const f2 = (n: number): boolean => n > 0 && g2(n - 1);",
        "const g2 = (m: number): boolean => m < 368 || f2(m); f2('x'.length);",
      ].join("\n")],
      ["w/src/g.ts", [
        "export const check = (kinds: Record<string, (v: string, max: number) => boolean>,",
        "  kind: string, v: string, most: number) => v.length > most || kinds[kind]!(v, 370);",
        "check({ wide: (v, max) => v.length > max }, 'wide', '', 372);",
      ].join("\n")],
      ["w/src/h.ts", [
        "export const check = (kinds: Record<string, (v: string, max: number) => boolean>,",
        "  kind: string, v: string) => kinds[kind]!(v, 370);",
        "check({ wide: (v, max) => v.length > max }, 'wide', '');",
      ].join("\n")],
      ["w/src/i.ts", [
        "export const f = (v: string, w: boolean) => { let lo = 2; let hi = 9;",
        "  if (w) { ({ lo, hi } = { lo, hi: 500 }); } return v.length > lo || v.length > hi; };",
        "export const cut = (v: string, max?: number) => {",
        "  if (max === undefined) { max = 502; } return v.length > max; };",
        "export const m = (v: string, n: number) => { n = v.length; return n < 504; };",
        "export const r = (v: string, k: number, caps: number[]) => {",
        "  caps = [506]; return v.length > caps[k]!; };",
        "export const most = (v: string, n: number, wide: boolean) => {",
        "  const m = 508; v.slice(0, m);",
        "  if (wide) { return n; } return m; };",
        "export const cutMost = (v: string) => v.slice(0, most(v, v.length, true));",
      ].join("\n")],
      ["w/src/j.ts", [
        "export const cut = (from: number, max = 0) => 'a long text'.slice(from, max);",
        "const run = (fn: (n: number) => string) => fn(510);",
        "run(cut.bind(null, 3)); const maker = () => cut; run(maker()); maker()(1);",
      ].join("\n")],
      ["w/src/m.ts", [
        "export const cut = (from: number, max = 0) => 'a long text'.length > max;",
        "const run = (fn: (n: number) => boolean) => fn(512);",
        "run(cut.bind(null, 3)); const maker = () => cut; run(maker()); maker()(1);",
      ].join("\n")],
      ["w/src/n.ts", [
        "export const cut = (from: number, max = 0) => 'a long text'.slice(from, max);",
        "interface Tools { cut: typeof cut }",
        "const bound = (): typeof cut => cut.bind(null, 3);",
        "const use = (t: Tools) => t.cut(514);",
        "use({ cut: bound() });",
      ].join("\n")],
      ["w/src/o.ts", [
        "export function cut(this: void, v: string, max: number) { return v.length > max; }",
        "cut('', 516);",
      ].join("\n")],
    ]);
    expect(literalCaps(files)(new Set(files.keys())).map((each) =>
      `${each.file}:${each.line} ${each.figure} ${each.how}`)).toEqual([
      "w/src/a.ts:5 128 binds printable's bound max",
      "w/src/a.ts:6 80 binds cut's bound room",
      "w/src/a.ts:6 64 binds passes's bound most",
      "w/src/a.ts:6 16 binds Clamp's bound high",
      "w/src/a.ts:7 32 binds pattern's bound max",
      "w/src/a.ts:8 256 is compared with value.length",
      "w/src/a.ts:8 2 is compared with items.length",
      "w/src/a.ts:10 512 is compared with n",
      "w/src/a.ts:11 16 ends a cut (slice)",
      "w/src/a.ts:11 6 ends a cut (slice)",
      "w/src/a.ts:12 1_024 clamps (Math.min)",
      "w/src/a.ts:13 32 bounds a quantifier {1,32}",
      "w/src/a.ts:14 2 bounds a quantifier {2,}",
      "w/src/a.ts:16 1024 is the default of max, a bound",
      "w/src/a.ts:19 9 is the default of most, a bound",
      "w/src/a.ts:23 4096 is compared with a.length + b.length",
      "w/src/a.ts:23 30_000 is compared with Date.now() - started",
      "w/src/a.ts:24 9 is compared with a.length * 2",
      "w/src/a.ts:25 2 bounds a quantifier {1,2}",
      "w/src/a.ts:28 32 binds joined's bound max",
      "w/src/a.ts:28 64 bounds a quantifier {1,64}",
      "w/src/a.ts:28 48 bounds a quantifier {1,48}",
      "w/src/a.ts:29 8 bounds a quantifier {…,8}",
      "w/src/a.ts:29 6 bounds a quantifier {…,6}",
      "w/src/a.ts:33 80 binds short's bound room",
      "w/src/a.ts:33 65 binds fewer's bound max",
      "w/src/a.ts:33 32 binds twice's bound max",
      "w/src/a.ts:33 200 binds half's bound max",
      "w/src/a.ts:33 3 binds under's bound low",
      "w/src/a.ts:34 40 binds pick's bound max",
      "w/src/a.ts:34 50 binds cast's bound max",
      "w/src/a.ts:34 60 binds orElse's bound max",
      "w/src/a.ts:34 70 binds plusOne's bound max",
      "w/src/a.ts:35 64 is compared with v.length",
      "w/src/a.ts:36 2 is compared with v.length",
      "w/src/a.ts:36 10 is compared with v.length",
      "w/src/a.ts:36 12 is compared with v.length",
      "w/src/a.ts:37 30 is compared with v.length",
      "w/src/a.ts:38 12 bounds a quantifier {1,(12 * 2)}",
      "w/src/a.ts:38 2 bounds a quantifier {1,(12 * 2)}",
      "w/src/a.ts:41 4096 is held by most, a bound",
      "w/src/a.ts:41 64 is held by bytes, a bound",
      "w/src/a.ts:41 64 is held by wide, a bound",
      "w/src/a.ts:41 1024 is held by wide, a bound",
      "w/src/a.ts:43 120 binds held's bound max",
      "w/src/c.ts:3 512 is held by #most, a bound",
      "w/src/c.ts:3 2048 is held by wide, a bound",
      "w/src/c.ts:8 300 is held by most, a bound",
      "w/src/c.ts:8 24 is held by b, a bound",
      "w/src/c.ts:13 4096 is the default of deep, a bound",
      "w/src/c.ts:15 8192 is the default export, a bound",
      "w/src/c.ts:17 128 is held by caps, a bound",
      "w/src/c.ts:19 777 is held by max, a bound",
      "w/src/c.ts:20 999 is held by #max, a bound",
      "w/src/c.ts:23 55 binds pack's bound max",
      "w/src/c.ts:25 333 is the default of lim, a bound",
      "w/src/c.ts:26 64 is the default of max, a bound",
      "w/src/c.ts:28 128 binds Fit's bound least",
      "w/src/c.ts:29 128 is held by N, a bound",
      "w/src/c.ts:29 96 is held by Q, a bound",
      "w/src/c.ts:30 256 is held by MOST, a bound",
      "w/src/c.ts:30 3 is held by LEAST, a bound",
      "w/src/c.ts:32 300 is held by most, a bound",
      "w/src/c.ts:34 128 is held by name, a bound",
      "w/src/c.ts:34 160 is held by #caps, a bound",
      "w/src/c.ts:36 40 is the default of most, a bound",
      "w/src/c.ts:36 6 is the default of least, a bound",
      "w/src/c.ts:37 48 binds Room's bound most",
      "w/src/c.ts:39 72 is held by most, a bound",
      "w/src/c.ts:43 144 binds printable's bound max",
      "w/src/c.ts:43 136 binds printable's bound max",
      "w/src/c.ts:44 56 binds Room's bound most",
      "w/src/checks.ts:15 8 is compared with v.length",
      "w/src/checks.ts:17 99 is compared with v.length",
      "w/src/d.ts:4 88 is held by most, a bound",
      "w/src/d.ts:4 92 is held by wide, a bound",
      "w/src/d.ts:6 120 is held by name, a bound",
      "w/src/d.ts:9 112 is held by most, a bound",
      "w/src/d.ts:12 52 binds Room's bound most",
      "w/src/d.ts:14 8 binds strings's bound max",
      "w/src/d.ts:17 30 is the default of max, a bound",
      "w/src/d.ts:18 46 binds over's bound max",
      "w/src/d.ts:19 54 is compared with v.length",
      "w/src/d.ts:19 58 is compared with v.length",
      "w/src/d.ts:20 4040 is the default export, a bound",
      "w/src/d.ts:22 150 binds a function's bound n",
      "w/src/d.ts:23 160 binds printable's bound max",
      "w/src/d.ts:24 170 is held by caps, a bound",
      "w/src/d.ts:25 180 is returned by most, a bound",
      "w/src/d.ts:26 190 is held by name, a bound",
      "w/src/d.ts:27 116 is held by most, a bound",
      "w/src/d.ts:28 62 binds Room's bound most",
      "w/src/d.ts:29 12 binds strings's bound max",
      "w/src/d.ts:30 24 is the default of most, a bound",
      "w/src/d.ts:30 36 binds Ctor's bound most",
      "w/src/d.ts:31 14 binds lines's bound least",
      "w/src/d.ts:32 16 binds wide's bound max",
      "w/src/d.ts:33 194 is held by most, a bound",
      "w/src/d.ts:34 198 is held by most, a bound",
      "w/src/d.ts:35 202 is returned by limit, a bound",
      "w/src/d.ts:35 206 is returned by limit, a bound",
      "w/src/d.ts:36 3 is the default of most, a bound",
      "w/src/d.ts:36 214 is held by most, a bound",
      "w/src/d.ts:37 2 is the default of least, a bound",
      "w/src/d.ts:37 218 is held by least, a bound",
      "w/src/d.ts:38 226 binds printable's bound max",
      "w/src/d.ts:39 234 is held by most, a bound",
      "w/src/d.ts:39 238 is held by most, a bound",
      "w/src/d.ts:39 7 is held by least, a bound",
      "w/src/d.ts:40 246 is returned by ifs, a bound",
      "w/src/d.ts:40 250 is returned by either, a bound",
      "w/src/d.ts:42 266 binds clamped's bound high",
      "w/src/d.ts:43 270 clamps (Math.max)",
      "w/src/d.ts:43 274 clamps (Math.max)",
      "w/src/d.ts:43 278 clamps (Math.max)",
      "w/src/d.ts:44 65_536 clamps (Math.min)",
      "w/src/d.ts:44 5 clamps (Math.min)",
      "w/src/d.ts:45 286 is held by y, a bound",
      "w/src/e.ts:3 132 binds a function's bound max",
      "w/src/f.ts:2 300 is compared with index",
      "w/src/f.ts:5 304 is compared with room",
      "w/src/f.ts:8 308 is compared with bytes",
      "w/src/f.ts:9 310 is compared with n",
      "w/src/f.ts:11 312 clamps (Math.min)",
      "w/src/f.ts:14 314 binds a function's bound max",
      "w/src/f.ts:14 316 binds a function's bound max",
      "w/src/f.ts:18 318 binds fits's bound max",
      "w/src/f.ts:20 320 binds agentsAt's bound most",
      "w/src/f.ts:22 322 binds printable's bound max",
      "w/src/f.ts:23 324 binds printable's bound max",
      "w/src/f.ts:25 326 binds tag's bound max",
      "w/src/f.ts:26 328 binds big's bound n",
      "w/src/f.ts:29 330 binds wide's bound n",
      "w/src/f.ts:33 332 is held by lim, a bound",
      "w/src/f.ts:33 334 is held by lim, a bound",
      "w/src/f.ts:37 338 is added to caps, a bound",
      "w/src/f.ts:39 342 is held by most, a bound",
      "w/src/f.ts:42 344 is held by slots, a bound",
      "w/src/f.ts:43 346 binds firstOf's bound caps",
      "w/src/f.ts:46 350 is held by most, a bound",
      "w/src/f.ts:48 352 steps first, a bound",
      "w/src/f.ts:50 354 steps left, a bound",
      "w/src/f.ts:53 2 steps x, a bound",
      "w/src/f.ts:53 358 steps x, a bound",
      "w/src/f.ts:54 360 steps at, a bound",
      "w/src/f.ts:56 362 steps at, a bound",
      "w/src/f.ts:57 364 is compared with index",
      "w/src/f.ts:59 366 is compared with index",
      "w/src/f.ts:62 368 is compared with m",
      "w/src/g.ts:2 370 binds wide's bound max",
      "w/src/g.ts:3 372 binds check's bound most",
      "w/src/h.ts:2 370 binds wide's bound max",
      "w/src/i.ts:1 9 is held by hi, a bound",
      "w/src/i.ts:2 500 is held by hi, a bound",
      "w/src/i.ts:4 502 is held by max, a bound",
      "w/src/i.ts:5 504 is compared with n",
      "w/src/i.ts:7 506 is held by caps, a bound",
      "w/src/i.ts:9 508 is held by m, a bound",
      "w/src/j.ts:2 510 binds cut's bound max",
      "w/src/m.ts:2 512 binds cut's bound max",
      "w/src/n.ts:4 514 binds cut's bound max",
      "w/src/o.ts:2 516 binds cut's bound max",
    ]);
  });

  it("finds the same literal caps whichever place it reads first, so whichever query the " +
     "solver is asked first, each search solved to its least fixpoint: a record's field read " +
     "by a key (`fieldsAt`), a returned function's calls (`callers`), a field " +
     "`Object.assign` copies (`changes`), a function reached both bound and unbound through " +
     "a function returning it or a field typed as it (`.bind`), a parameter it binds named by " +
     "its place in the source", () => {
    /**
     * Each case: two files, `k.ts` and `l.ts`, and the lines both read orders find.
     */
    const cases: readonly (readonly [readonly string[], readonly string[], readonly string[]])[] = [
      [[
        "export const check = (kinds: Record<string, (v: string, max: number) => boolean>,",
        "  kind: string, v: string, most: number) => v.length > most || kinds[kind]!(v, 370);",
      ], [
        "check({ wide: (v, max) => v.length > max }, 'wide', '', 372);",
      ], ["w/src/k.ts:2 370 binds wide's bound max", "w/src/l.ts:2 372 binds check's bound most"]],
      [[
        "export const check = (most: number) => (fns: Record<string, (n: number) => boolean>,",
        "  k: string, v: string, max: number) => v.length > most || v.length > max || fns[k]!(1);",
      ], [
        "check(374)({ a: (n) => n > 0 }, 'a', '', 376);",
      ], ["w/src/l.ts:2 374 binds check's bound most",
          "w/src/l.ts:2 376 binds a function's bound max"]],
      [[
        "type Fits = Record<string, (v: string, max: number) => boolean>;",
        "export const check = (fns: Fits, extra: Fits, k: string, v: string, most: number) => {",
        "  Object.assign(fns, extra); return v.length > most || fns[k]!(v, 378); };",
      ], [
        "check({}, { a: (v, max) => v.length > max }, 'a', '', 380);",
      ], ["w/src/k.ts:3 378 binds a's bound max", "w/src/l.ts:2 380 binds check's bound most"]],
      [[
        "type Walk = (fns: Record<string, Walk>, k: string, v: string, most: number) => boolean;",
        "export const check: Walk = (fns, k, v, most) =>",
        "  v.length > most || fns[k]!(fns, k, v, 382);",
      ], [
        "check({ a: check }, 'a', '', 384);",
      ], ["w/src/k.ts:3 382 binds check's bound most",
          "w/src/l.ts:2 384 binds check's bound most"]],
      [[
        "export interface Fits { fits(v: string, max: number): boolean }",
        "class A implements Fits { fits(v: string, max: number) { return v.length > max; } }",
        "export const check = (f: Fits) => f.fits('', 386); export const a = new A();",
      ], [
        "import type { Fits } from './k';",
        "class B implements Fits { fits(v: string, most: number) { return v.length > most; } }",
        "export const b = new B(); check(b);",
      ], ["w/src/k.ts:3 386 binds fits's bound max"]],
      [[
        "import { maker } from './l';",
        "export const cut = (from: number, max = 0) => 'a long text'.slice(from, max);",
        "const run = (fn: (n: number) => string) => fn(388);",
        "run(cut.bind(null, 3)); run(maker(1)); maker(1)(1);",
      ], [
        "import { cut } from './k';",
        "export const maker = (most: number) => { 'a long text'.slice(0, most); return cut; };",
      ], ["w/src/k.ts:3 388 binds cut's bound max"]],
      [[
        "export const cut = (from: number, max = 0) => 'a long text'.slice(from, max);",
        "export interface Tools { cut: typeof cut }",
        "export const use = (t: Tools) => t.cut(389);",
      ], [
        "import { cut, use } from './k';",
        "const bound = (most: number): typeof cut => {",
        "  'a long text'.slice(0, most); return cut.bind(null, 3); };",
        "use({ cut: bound(1) });",
      ], ["w/src/k.ts:3 389 binds cut's bound max"]],
    ];
    for (const [defined, called, all] of cases) {
      const files = new Map([
        ["w/src/k.ts", defined.join("\n")],
        ["w/src/l.ts", ["import { check } from './k';", ...called].join("\n")]]);
      /** Every cap the places read so far bound, after a read of each file in `read`. */
      const found = (read: readonly string[]): string[] => {
        const net = literalCaps(files);
        return read.map((file) => net(new Set([file]))).at(-1)!.map((each) =>
          `${each.file}:${each.line} ${each.figure} ${each.how}`).sort();
      };
      expect(found(["w/src/k.ts", "w/src/l.ts"])).toEqual(all);
      expect(found(["w/src/l.ts", "w/src/k.ts"])).toEqual(all);
    }
  });

  it("solves each search that may meet itself on the one work list, a query read again only " +
     "when one it read gains a member, so each ends: a function " +
     "returning its own call or another's that returns it, a record passed on through " +
     "recursive calls, many parameters, a chain or a table of many functions, a chain passed " +
     "many records, a function bound again and again, a cycle of many functions", () => {
    const fits = "Record<string, (v: string, max: number) => boolean>";
    const made = "(v: string, max: number) => boolean";
    const shapes: readonly (readonly [string, readonly string[]])[] = [
      [[
        `export const make = (n: number): (${made}) =>`,
        "  n > 0 ? make(n - 1) : (v, max) => v.length > max;",
        "make(1)('', 390);",
      ].join("\n"), ["w/src/a.ts:3 390 binds a function's bound max"]],
      [[
        `export function make(n: number): ${made} {`,
        "  if (n > 0) { return make(n - 1); } return (v, max) => v.length > max; }",
        "make(1)('', 390);",
      ].join("\n"), ["w/src/a.ts:3 390 binds a function's bound max"]],
      [[
        `export const ping = (n: number): (${made}) =>`,
        "  n > 0 ? pong(n - 1) : (v, max) => v.length > max;",
        `const pong = (n: number): (${made}) => ping(n);`,
        "pong(1)('', 390);",
      ].join("\n"), ["w/src/a.ts:4 390 binds a function's bound max"]],
      [[
        `export const walk = (on: ${fits}, k: string, v: string): boolean =>`,
        `  on[k]!(v, 392) || ${Array.from({ length: 8 }, () => "walk(on, k, v)").join(" || ")};`,
        "walk({ a: (v, max) => v.length > max }, 'a', '');",
      ].join("\n"), ["w/src/a.ts:2 392 binds a's bound max"]],
      [[
        `type Fits = ${fits};`,
        "export const p0 = (r: Fits, v: string) => r['a']!(v, 394);",
        ...Array.from({ length: 11 }, (_, i) =>
          `const p${i + 1} = (r: Fits, v: string) => p${i}(r, v);`),
        "p11({ a: (v, max) => v.length > max }, '');",
      ].join("\n"), ["w/src/a.ts:2 394 binds a's bound max"]],
      [[
        `type Fits = ${fits};`,
        "export const w1 = (on: Fits, k: string, v: string): boolean => on[k]!(v, 397) || " +
          "w2(on, k, v);",
        ...Array.from({ length: 8 }, (_, i) => `const w${i + 2} = (on: Fits, k: string, ` +
          `v: string): boolean => w${i + 1}(on, k, v) || w${i + 3}(on, k, v);`),
        "const w10 = (on: Fits, k: string, v: string): boolean => w9(on, k, v);",
        "w10({ a: (v, max) => v.length > max }, 'a', '');",
      ].join("\n"), ["w/src/a.ts:2 397 binds a's bound max"]],
      [[
        `type Fits = ${fits};`,
        ...Array.from({ length: 10 }, (_, i) => `${i === 0 ? "export " : ""}const t${i} = ` +
          `(on: Fits, k: string, v: string): boolean => ${i === 0 ? "on[k]!(v, 399) || " : ""}` +
          Array.from({ length: 10 }, (_, j) => j).filter((j) => j !== i)
            .map((j) => `t${j}(on, k, v)`).join(" || ") + ";"),
        "t9({ a: (v, max) => v.length > max }, 'a', '');",
      ].join("\n"), ["w/src/a.ts:2 399 binds a's bound max"]],
      [[
        `type Fits = ${fits};`,
        "export const p0 = (on: Fits, k: string, v: string): boolean => on[k]!(v, 401);",
        ...Array.from({ length: 5 }, (_, i) => `const p${i + 1} = (on: Fits, k: string, ` +
          `v: string): boolean => p${i}(on, k, v);`),
        "export const all = () => {",
        ...Array.from({ length: 40 }, (_, i) =>
          `  const r${i}: Fits = { a: (v, max) => v.length > max }; p5(r${i}, 'a', '');`),
        "};",
      ].join("\n"), ["w/src/a.ts:2 401 binds a's bound max"]],
      [[
        "export const f = (a: number, b: number, max: number) => 'a long text'.slice(a, max);",
        "let g = f.bind(null, 1); g = g.bind(null, 1);",
        "g(403);",
      ].join("\n"), ["w/src/a.ts:3 403 binds f's bound max"]],
      [[
        ...Array.from({ length: 10 }, (_, i) => `export const f${i} = (n: number): boolean => ` +
          `${i === 0 ? "n > 396 || " : ""}${Array.from({ length: 10 }, (_, j) => j)
            .filter((j) => j !== i).map((j) => `f${j}(n - 1)`).join(" || ")};`),
        "f0('x'.length);",
      ].join("\n"), ["w/src/a.ts:1 396 is compared with n"]],
      [[
        ...Array.from({ length: 10 }, (_, i) => `export const g${i} = (n: number): boolean => ` +
          `${i === 0 ? "n > 398 || " : ""}${Array.from({ length: 10 }, (_, j) => j)
            .filter((j) => j !== i).map((j) => `g${j}(n - 1)`).join(" || ")};`),
      ].join("\n"), []],
      [[
        ...Array.from({ length: 10 }, (_, i) => `export const h${i} = (n: number): boolean => ` +
          `n > 398 || ${Array.from({ length: 10 }, (_, j) => j)
            .filter((j) => j !== i).map((j) => `h${j}(n - 1)`).join(" || ")};`),
      ].join("\n"), []],
    ];
    for (const [source, found] of shapes) {
      const files = new Map([["w/src/a.ts", source]]);
      expect(literalCaps(files)(new Set(files.keys())).map((each) =>
        `${each.file}:${each.line} ${each.figure} ${each.how}`)).toEqual(found);
    }
  });

  it("reaches every search of the net only through the solver: no function of the net " +
     "(`literalCaps`, `Modules`, `Solver`), a declaration, a method or an accessor, or a " +
     "function a variable, a field, an object's field or an `=` holds, reaches itself through " +
     "the functions it names, but a syntax tree's walk (`ts.forEachChild`); and each kind's " +
     "body is written where it is registered, so only the solver runs it", () => {
    const file = join(PLATFORM, "ci", "guards", "limits.test.ts");
    const program = ts.createProgram([file], { noResolve: true, noLib: true, types: [] });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(file)!;
    const nets = source.statements.filter((each) =>
      (ts.isFunctionDeclaration(each) && each.name?.text === "literalCaps")
      || (ts.isClassDeclaration(each) && ["Modules", "Solver"].includes(each.name?.text ?? "")));
    /**
     * A function's name: a declaration's, a method's or an accessor's, or its holder's: a
     * variable, a field or an object's field it initialises, or the target an `=` gives it to.
     */
    const nameOf = (node: ts.Node): ts.Node | undefined => {
      if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)
          || ts.isAccessor(node)) {
        return node.name;
      }
      if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) {
        return undefined;
      }
      const holder = node.parent;
      if ((ts.isVariableDeclaration(holder) || ts.isPropertyDeclaration(holder)
           || ts.isPropertyAssignment(holder)) && holder.initializer === node) {
        return holder.name;
      }
      return ts.isBinaryExpression(holder) && holder.right === node
        && holder.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? ts.isPropertyAccessExpression(holder.left) ? holder.left.name : holder.left
        : undefined;
    };
    const functions = new Map<ts.Symbol, ts.Node>();
    /** Each function by the declaration naming it, which an object's type's field points to. */
    const declared = new Map<ts.Node, ts.Node>();
    const bodies: ts.Node[] = [];
    const collect = (node: ts.Node): void => {
      const name = ts.isFunctionLike(node) ? nameOf(node) : undefined;
      const symbol = name === undefined ? undefined : checker.getSymbolAtLocation(name);
      if (symbol !== undefined) {
        functions.set(symbol, node);
        declared.set(name!.parent, node);
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
          && node.expression.name.text === "kind") {
        bodies.push(node.arguments.at(-1)!);
      }
      ts.forEachChild(node, collect);
    };
    nets.forEach(collect);
    const named = new Set(functions.values());
    /** Each function's calls of the net's functions; a tree walk's own aside. */
    const calls = new Map<ts.Node, Set<ts.Node>>();
    const refer = (node: ts.Node): void => {
      const symbol = ts.isIdentifier(node) || ts.isPrivateIdentifier(node)
        ? checker.getSymbolAtLocation(node) : undefined;
      const callee = symbol === undefined ? undefined : functions.get(symbol)
        ?? symbol.declarations?.map((each) => declared.get(each))
          .find((each) => each !== undefined);
      let from = node.parent;
      while (from !== undefined && !named.has(from)) {
        from = from.parent;
      }
      const walk = ts.isCallExpression(node.parent) && node.parent.arguments[1] === node
        && node.parent.expression.getText(source) === "ts.forEachChild";
      if (callee !== undefined && from !== undefined && nameOf(callee) !== node
          && !(from === callee && walk)) {
        calls.set(from, (calls.get(from) ?? new Set()).add(callee));
      }
      ts.forEachChild(node, refer);
    };
    nets.forEach(refer);
    /** Whether `at` reaches itself through the calls. */
    const loops = (at: ts.Node): boolean => {
      const seen = new Set<ts.Node>();
      const pending = [...calls.get(at) ?? []];
      for (let each = pending.pop(); each !== undefined; each = pending.pop()) {
        if (each === at) {
          return true;
        }
        if (!seen.has(each)) {
          seen.add(each);
          pending.push(...calls.get(each) ?? []);
        }
      }
      return false;
    };
    const line = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    expect(bodies.length).toBeGreaterThan(10);
    expect([...named].filter(loops).map((each) => `${nameOf(each)!.getText()}:${line(each)}`))
      .toEqual([]);
    expect(bodies.filter((each) => !ts.isArrowFunction(each) && !ts.isFunctionExpression(each))
      .map((each) => `${each.getText()}:${line(each)}`)).toEqual([]);
  });

  it("finds a literal cap a text spells: a query's LIMIT, a figure it compares with a " +
     "function's result or a subquery, the value bound to its LIMIT ? or joined in as its " +
     "count, through a constant or a function holding the query and a prepared statement, " +
     "and a pattern a constant holds; never a column compared, an equality, or LIMIT 1", () => {
    const files = new Map([["w/src/q.ts", [
      "const PAGE = 'SELECT a FROM t ORDER BY a LIMIT ?';",
      "const newest = 'SELECT v FROM h WHERE p = ? ORDER BY v DESC LIMIT ?';",
      "export function q(sql: { exec(text: string, ...bound: unknown[]): unknown }, " +
        "most: number, after: string[] | null) {",
      "  sql.exec('SELECT a FROM t LIMIT 64');",
      "  sql.exec('SELECT a FROM t WHERE a > ? ORDER BY a LIMIT ? OFFSET ?', 'x', 32, 0);",
      "  sql.exec(PAGE, 48);",
      "  sql.exec(`DELETE FROM h WHERE v IN (${newest})`, 'p', most);",
      "  sql.exec(`SELECT a FROM t ${after === null ? '' : 'WHERE a > ? '}LIMIT ?`, " +
        "...(after ?? []), 40);",
      "  sql.exec('SELECT a FROM t WHERE length(a) <= 300 AND (SELECT n FROM u) < 400 " +
        "AND 500 > count(b)');",
      "  sql.exec('SELECT a FROM t WHERE length(a) BETWEEN 2 AND 600 AND status < 200 " +
        "AND id = 700 LIMIT 1');",
      "  sql.exec(`SELECT a FROM t LIMIT ${24}`);",
      "  sql.exec(shown(), 56);",
      "}",
      "q(null!, 20, null);",
      "function shown() { return 'SELECT a FROM t LIMIT ?'; }",
      "export function page(db: { prepare(text: string): " +
        "{ all(...bound: unknown[]): unknown } }) {",
      "  const rows = db.prepare('SELECT a FROM t WHERE a > ? LIMIT ?');",
      "  return rows.all('x', 72) && db.prepare('SELECT a FROM t LIMIT ?').all(88);",
      "}",
      "const SOURCE = '^[a-z]{1,96}$';",
      "export const named = (v: string) => new RegExp(SOURCE).test(v);",
    ].join("\n")]]);
    expect(literalCaps(files)(new Set(files.keys())).map((each) =>
      `${each.file}:${each.line} ${each.figure} ${each.how}`)).toEqual([
      "w/src/q.ts:4 64 limits a query's rows (LIMIT 64)",
      "w/src/q.ts:5 32 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:6 48 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:8 40 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:9 300 is compared in a query with a function's result or a subquery",
      "w/src/q.ts:9 400 is compared in a query with a function's result or a subquery",
      "w/src/q.ts:9 500 is compared in a query with a function's result or a subquery",
      "w/src/q.ts:10 2 is compared in a query with a function's result or a subquery",
      "w/src/q.ts:10 600 is compared in a query with a function's result or a subquery",
      "w/src/q.ts:11 24 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:12 56 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:14 20 binds q's bound most",
      "w/src/q.ts:18 72 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:18 88 limits a query's rows (LIMIT ?)",
      "w/src/q.ts:21 96 bounds a quantifier {1,96}",
    ]);
  });

  it("passes a literal cap only in a file an unticked owed line of a literal-owing branch " +
     "names, and fails each such branch no unticked line owes, and each source file such a " +
     "line names that holds no literal cap (a stale excuse)", () => {
    const files = new Map([
      ["w/src/a.ts", "export const a = (v: string) => v.length > 128;"],
      ["w/src/b.ts", "export const b = (v: string) => v.slice(0, 64);"],
      ["w/src/limits.ts", "export const WIDE_MAX = 300;"],
    ]);
    const found = literalCaps(files)(new Set(files.keys()));
    // A read in parts reads only the places in the files it is handed; the next, the rest.
    const read = literalCaps(files);
    expect(read(new Set(["w/src/b.ts"]))).toEqual([found[1]]);
    expect(read(new Set(files.keys()))).toEqual(found);
    const sourced = new Set(files.keys());
    const owing = (lines: readonly string[]) => owedBranches([lines.join("\n")]);
    // Two branches that owe literals; the first names `w/src/a.ts`, which holds a cap; each
    // names a file that is no source.
    const literals = ["untangle/literals-a", "untangle/literals-b"];
    const first = literals[0]!;
    const all = literals.map((branch, at) =>
      `- [ ] ${branch}: ${at === 0 ? "\`w/src/a.ts\`, " : ""}\`w/guards/g.ts\``);
    expect(unnamedCaps(found, owing(all), sourced, literals)).toEqual([
      "platform/w/src/b.ts:1: 64 ends a cut (slice): name it, a constant the limits audit " +
        "ties or lists as no cap, or owe its file on an unticked owed line of " +
        literals.join(", "),
    ]);
    // A source file a line names for another reason (where widths should go) excuses nothing:
    // it holds no cap, so the line is stale, and a cap written there later would fail.
    expect(unnamedCaps(found, owing([...all, `- [ ] ${first}: name them in ` +
                                               "`w/src/limits.ts`"]), sourced, literals))
      .toEqual([
        `platform/w/src/limits.ts: an open owed line of ${first} names ` +
          "it, but it holds no literal cap: take it off the line, or write the line so no " +
          "code span names it",
        expect.stringMatching(/^platform\/w\/src\/b\.ts:1: 64 ends a cut \(slice\): /),
      ]);
    // With no branch owing literals, the advice says that owing a cap needs one put in.
    expect(unnamedCaps(found, owing(all), sourced, [])).toEqual([
      expect.stringMatching(/^platform\/w\/src\/a\.ts:1: 128 is compared with v\.length: /),
      "platform/w/src/b.ts:1: 64 ends a cut (slice): name it, a constant the limits audit " +
        "ties or lists as no cap, or owe its file on an unticked owed line of a branch put " +
        "in LITERALS, which names none now",
    ]);
    // A source file two branches owe: one slice could finish with the file's caps left.
    expect(unnamedCaps(found, owing(["- [ ] untangle/x: `w/src/a.ts`",
                                     "- [ ] untangle/y: `w/src/a.ts`, `w/src/b.ts`"]), sourced,
                       ["untangle/x", "untangle/y"])).toEqual([
      "platform/w/src/a.ts: open owed lines of untangle/x, untangle/y each name it: owe it " +
        "on one, and name it on the others without a code span",
    ]);
    // A ticked line, or another branch's, owes nothing; a branch no line owes is stale.
    expect(unnamedCaps(found, owing([`- [x] ${first}: ` + "`w/src/a.ts`",
                                     "- [ ] untangle/other: `w/src/b.ts`"]), sourced,
                       literals)).toEqual([
      ...literals.map((branch) => `LITERALS names ${branch}, which no unticked owed line ` +
                      "owes: take it out"),
      expect.stringMatching(/^platform\/w\/src\/a\.ts:1: 128 is compared with v\.length: /),
      expect.stringMatching(/^platform\/w\/src\/b\.ts:1: 64 ends a cut \(slice\): /),
    ]);
  });

  it("ties every number in Worker and runner source to limits-audit.md, as a cap or no cap",
     () => {
    const files = sources();
    expect(check(files, configs(), readFileSync(join(REPO, AUDIT_PATH), "utf8"), fromDisk,
                 jsonFiles(files), owedBranches(decisions()))).toEqual([]);
  });

  it("takes the branches only unticked owed lines name, in backticks or not", () => {
    const text = ["- [ ] a (`untangle/one`) and", "  untangle/two.", "- [x] (untangle/done)",
                  "- [ ] see `.agents/skills/untangle/SKILL.md`, fix/three",
                  "- [ ] its pin (`land/four`)"].join("\n");
    expect([...owedBranches([text]).keys()].sort())
      .toEqual(["fix/three", "land/four", "untangle/one", "untangle/two"]);
    // The prefixes are the owed record's own, as the Python gates read them.
    const python = readFileSync(join(REPO, "scripts/review_checks.py"), "utf8");
    expect(/^FIX_BRANCH = r"\(\?:([a-z|]+)\)\//m.exec(python)?.[1]).toBe(FIX_PREFIXES);
    // Each branch with the code spans its items name: the files a literal cap is owed in.
    expect([...owedBranches([["- [ ] `untangle/limits-literals`: `owner/src/a.ts` (64),",
                              "  `owner/src/b.ts` (8).", "- [x] `untangle/limits-literals`: " +
                              "`owner/src/c.ts`"].join("\n")]).get("untangle/limits-literals")!])
      .toEqual(["untangle/limits-literals", "owner/src/a.ts", "owner/src/b.ts"]);
  });

  it("ties them on the tree the cutover leaves: its deletes and edits made, the audit's " +
     "anchored edit too, each moved file at its new path and what names it re-pointed", () => {
    // The tree the cutover leaves: what the dry run applies, less what it keeps for anchored
    // entries (an anchored edit of code anchors text the cutover rewrites by hand), and the
    // audit with every edit, anchored too (its edits cut whole table rows, exact as text). Each
    // move of a file that stays, which neither makes, is read as the kit's move rule makes it:
    // the file at its new path, every mention of its path re-pointed (`repointed`).
    const tree = treeFiles(["platform", AUDIT_PATH]);
    const code = applied(tree, "hold", applicable()).left;
    const moved = new Map([...moves()].map(([from, to]) =>
      [from.replace(/^platform\//, ""), to.replace(/^platform\//, "")] as const));
    expect([...moved.values()]).toContain("owner/src/policy-document.ts");
    expect(() => repointed("docs/decisions/untangle-2026-11/limits-guard.md", ""))
      .toThrow("is under the keep of docs/decisions, left as written");
    const was = new Map([...moved].map(([from, to]) => [to, from]));
    const read: Read = (file) => {
      const text = moved.has(file) ? undefined : code.get(`platform/${was.get(file) ?? file}`);
      return text === undefined ? null : repointed(`platform/${file}`, text);
    };
    const left = (paths: Iterable<string>) => new Map([...paths].flatMap((path) => {
      const text = read(moved.get(path) ?? path);
      return text === null ? [] : [[moved.get(path) ?? path, text] as const];
    }));
    const text = repointed(AUDIT_PATH, applied(new Map([[AUDIT_PATH, tree.get(AUDIT_PATH)!]]),
                                               "hold").left.get(AUDIT_PATH)!);
    const files = left(sources().keys());
    expect(check(files, left(configs().keys()), text, read, jsonFiles(files, read),
                 owedBranches(decisions()))).toEqual([]);
  });

  it("fails a number added to the control record in no row: a third tier limit (Fact 15 " +
     "allows two)", () => {
    const control = JSON.parse(fromDisk(CONTROL_RECORD)!) as { tiers: { free: object } };
    const text = JSON.stringify({ ...control, tiers: { ...control.tiers,
      free: { ...control.tiers.free, runs_a_day: 50 } } }, null, 2);
    const read: Read = (file) => file === CONTROL_RECORD ? text : fromDisk(file);
    const files = sources();
    expect(check(files, configs(), readFileSync(join(REPO, AUDIT_PATH), "utf8"), read,
                 jsonFiles(files, read), owedBranches(decisions()))).toEqual([
      "platform/deploy/control.json:10: tiers.free.runs_a_day is 50, in no row of the limits " +
      "audit and not listed as no cap: give it its row, class and reason, or list it under " +
      "its \"Not listed\" kind"]);
  });

  it("reads the Workers' and both runners' sources, no test, the configs' limits, the JSON " +
     "records, the control record and every JSON a source imports but lock files and " +
     "migrations", () => {
    const files = [...sources().keys()];
    for (const each of ["owner/src/", "gateway/src/", "contract/src/", "doors/src/",
                        "sandbox/runner/", "desktop/runner/"]) {
      expect(files.some((file) => file.startsWith(each)), each).toBe(true);
    }
    expect(files.filter((file) => /\.test\.|\/test\//.test(file))).toEqual([]);
    expect(configFindings(configs()).map((each) => `${each.file} ${each.name}`))
      .toEqual(expect.arrayContaining(["codemode/wrangler.jsonc limits.cpu_ms",
                                       "owner/wrangler.jsonc limits.subrequests"]));
    const json = jsonFiles(sources());
    expect(jsonFindings(json).map((each) => `${each.file} ${each.name}`))
      .toEqual(expect.arrayContaining([
        "sources/records/codex.json cli.definition.instructions.max_bytes",
        "contract/wake-kinds.json kinds.0.push.max_body_bytes",
        "doors/shared-apps.json apps.0.profile.max_skew_seconds",
        "sandbox/runner/runner-speaks.json .", "deploy/control.json sandbox_renewal_window_s"]));
    expect([...json.keys()].filter((file) => /package(?:-lock)?\.json$|migrations/.test(file)))
      .toEqual([]);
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
        "const enum Width { Name = 128, Auto }",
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
      "owner/src/c.ts Width.Name 128",
    ]);
  });

  it("reads a named figure exactly: grouped and ending at a non-digit, in a binary unit, a " +
     "time (by its nearest part that says one) in any time unit, a share as a percentage " +
     "and nothing else, a rounding only where declared, a unit a marker declares for a name " +
     "that says none", () => {
    /** Whether `cell`'s first named figure reads `value`, `name`'s, exactly. */
    const reads = (name: string, value: number, cell: string): boolean => {
      const [figure] = named(cell).figures;
      try {
        return figure !== undefined && figure.figure === expected(name, value, figure.unit,
          figure.round, figure.names[0]!.split("@")[1] ?? null);
      } catch {
        return false;
      }
    };
    const yes: readonly (readonly [string, number, string])[] = [
      ["OPEN", 16_000, "<!--OPEN-->16,000"], ["BYTES", 4 * 2 ** 20, "<!--BYTES-->4 MiB"],
      ["IMAGE_MAX", 1.5 * 2 ** 20, "<!--IMAGE_MAX-->1.5 MiB"],
      ["TAIL_UNITS", 4 * 2 ** 20, "<!--TAIL_UNITS-->4 Mi UTF-16 units"],
      ["TTL_S", 86_400, "<!--TTL_S-->86,400 s"], ["TTL_S", 86_400, "a day: <!--TTL_S-->1 day"],
      ["DEADLINE_MS", 86_400_000, "<!--DEADLINE_MS-->24 hours"],
      ["KEEP_DAYS", 30, "<!--KEEP_DAYS-->30 days"], ["SETTINGS.keep_days.1", 30,
                                                      "<!--SETTINGS.keep_days.1-->30 days"],
      ["LIMITS.flowTtlS", 600, "<!--LIMITS.flowTtlS-->600 s"],
      ["COST", 2.25, "<!--COST-->2.25 a byte"], ["RATE", 186_413.51, "<!--RATE ~2-->0.18 MiB/s"],
      ["MOST_MS", 2 ** 31 - 1, "<!--MOST_MS-->2,147,483,647 ms"], ["NONE_S", 0, "<!--NONE_S-->0 s"],
      ["cli.login.expires.s", 600, "<!--cli.login.expires.s-->10 minutes"],
      ["profile.max_skew_seconds", 300, "<!--profile.max_skew_seconds-->300 s"],
      ["GAP_MIN", 1, "<!--GAP_MIN@minutes-->1 minute"], ["SHARE", 100, "<!--SHARE-->100%"],
      ["FILE.client_share", 50, "<!--FILE.client_share-->50%"],
      ["FILE.owner_reserve", 0, "<!--FILE.owner_reserve@%-->0%"],
      ["WAKE.batchWindowS.low", 0, "<!--WAKE.batchWindowS.low-->0 s"],
      ["SET.retention_days.1", 1, "<!--SET.retention_days.1-->1 day."],
      ["SHARE", 100, "<!--SHARE-->100 %"],
      ["OPEN", 16_000, "<!--OPEN-->16,000, then"],
      ["tiers.paid.storage_bytes", 250e9, "<!--tiers.paid.storage_bytes-->250 GB"],
    ];
    expect(yes.filter(([name, value, cell]) => !reads(name, value, cell))).toEqual([]);
    const no: readonly (readonly [string, number, string])[] = [
      ["ROWS", 1_000, "<!--ROWS-->1000 rows"], ["OPEN", 16_000, "<!--OPEN-->16,001"],
      ["BYTES", 40_000 * 2 ** 20, "<!--BYTES-->40 GiB"], ["TTL_S", 30, "<!--TTL_S-->30 minutes"],
      ["TTL_S", 30, "<!--TTL_S-->30"], ["DEADLINE_MS", 1_000, "<!--DEADLINE_MS-->1,000 s"],
      ["COUNT", 3, "<!--COUNT-->3.5"], ["COUNT", 3, "<!--COUNT-->3 s"],
      ["RATE", 186_413.51, "<!--RATE-->0.18 MiB/s"], ["SLOTS", 4, "<!--SLOTS-->16 slots of 4 MiB"],
      ["PARTS", 64, "<!--PARTS-->4,096 (64 GiB)"], ["TTL_S", 60, "<!--TTL_S@minutes-->1 minute"],
      ["GAP_MIN", 1, "<!--GAP_MIN@slots-->1 minute"], ["OPEN", 16_000, "16,000"],
      ["OPEN", 16_000, "<!--OPEN-->16,0000"], ["OPEN", 1_234, "<!--OPEN-->1,2345"],
      ["OPEN", 1, "<!--OPEN-->1,2345"], ["OPEN", 16, "<!--OPEN-->16.5.1"],
      ["COUNT", 100, "<!--COUNT-->100%"], ["OPEN", 1_024, "<!--OPEN@MiB-->1 MiB"],
      ["COUNT", 100, "<!--COUNT-->100 %"], ["FILE.client_share", 50, "<!--FILE.client_share-->50"],
      ["FILE.client_share", 50, "<!--FILE.client_share@%-->50%"],
      ["WAKE.batchWindowS.low", 0, "<!--WAKE.batchWindowS.low-->0"],
      ["WAKE.batchWindowS.high", 9, "<!--WAKE.batchWindowS.high@s-->9 s"],
      ["tiers.free.storage_bytes", 25e9, "<!--tiers.free.storage_bytes-->25 GiB"],
      ["COUNT", 25, "<!--COUNT@GB-->25 GB"],
    ];
    expect(no.filter(([name, value, cell]) => reads(name, value, cell))).toEqual([]);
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
  const audit = (rows: readonly string[], notCaps: readonly string[]) => [
    "- **tier**: a class, no kind.", "- **vendor limit**: a vendor's.",
    "- **technical ceiling**: a fact's.", "", "Not listed:", "- **timing**: internal timings.",
    "- **protocol**: codes.", "",
    "| Where | Value | Bounds | A user hits | Class | Reason |", "|---|---|---|---|---|---|",
    ...rows, "", "## Not caps", "", "| File | Not caps | Kind |", "|---|---|---|", ...notCaps,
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

  it("passes each number tied by its row and named at its figure, or listed as no cap: a " +
     "method a row names, a row naming a constant through the file that imports it, a " +
     "class's static, an owed class with its owed line, each JSON number by a braced path " +
     "(a file's name telling two apart), and what only renames one",
     () => {
    const text = audit([
      row("`owner/src/b.ts` `OPEN`; `owner/src/a.ts` `fitted`, `#kept`", "<!--OPEN-->16,000"),
      row("`owner/src/a.ts` `TICKET_S`, `ADDED`", "<!--TICKET_S-->30 s (2 tries of 15 s); " +
          "<!--ADDED-->64"),
      row("`owner/wrangler.jsonc` `limits.subrequests`", "<!--limits.subrequests-->1,000"),
      row("`owner/src/b.ts` `LIMIT`", "<!--SPARE-->9"),
      row("`owner/src/a.ts` `A.MOST`", "<!--A.MOST-->5", "none (owed to `untangle/a-most`)"),
      row("`owner/{a,b}.json` `max_s`", "<!--kinds.0.push.max_s-->10 s, " +
          "<!--kinds.1.push.max_s-->20 s, <!--b.json:push.max_s-->30 s"),
    ], ["| `owner/src/a.ts` | `RETRY_S` | timing |",
        "| `owner/src/a.ts` | `CODES` | protocol |",
        "| `owner/src/b.ts` | `GONE_LATER` | timing |"]);
    expect(check(files, config, text, readJson, json,
                 new Map([["untangle/a-most", new Set<string>()]]))).toEqual([]);
  });

  it("fails a new number in no row, a changed value (renamed too), a tied number its Value " +
     "cell names nowhere (row 314's `maxFlowRows` at 10), a figure for another number " +
     "(`16 slots of 4 MiB` for 4), a marker naming nothing tied or standing before no figure, " +
     "a time unit on a number that says none, a constant or static it cannot work out " +
     "(`Number(\"9\")` listed or not), a JSON key's number, tied or not, a row or entry naming " +
     "what left its file (a record's field too), a number both tied and listed, a class or " +
     "kind the audit does not define, a branch owed by no owed line, and a file's name that " +
     "is no whole part of the path it tells apart", () => {
    const unread = new Map([...files, ["owner/src/c.ts", [
      "const PARSED = Number(\"9\"); const PICKED = Math.random() > 0.5 ? 7 : 9;",
      "const NAMES = [\"a\", \"b\"]; const WIDE = NAMES.length * 3; " +
        "const FLOWS = { open: 10, rows: 10 };",
      "export class K { static readonly ODD = Number(\"4\"); static readonly FINE = 2; }",
      "export const MAX_X = parseInt(\"9\");",
      "const SLOTS = 4; const LATER = 3; const MORE_S = 20; const PLAIN = 5;",
    ].join("\n")]]);
    const text = audit([
      row("`owner/src/a.ts` `OPEN`, `TICKET_S`", "<!--OPEN-->16,000; <!--TICKET_S-->60 s"),
      row("`owner/src/a.ts` `FLOW_S`", "600 s"),
      row("`owner/src/z.ts` `MOST`", "8"),
      row("`owner/wrangler.jsonc` `limits.cpu_ms`", "300,000 ms"),
      row("`RUNS_CEILING`", "1,000"),
      row("`owner/src/b.ts` `LIMIT`", "<!--LIMIT.most-->8"),
      row("`owner/src/c.ts` `PARSED`, `K.ODD`", "9; 4"),
      row("`owner/src/c.ts` `FLOWS.open`, `FLOWS.rows`", "<!--FLOWS.open-->10 open; 50 rows"),
      row("`owner/src/c.ts` `K.FINE`", "<!--K.FINE-->2", "x"),
      row("`owner/a.json` `max_s`", "<!--kinds.0.push.max_s-->10 s, " +
          "<!--kinds.1.push.max_s-->10 s"),
      row("`owner/a.json` `gone`", "1"),
      row("`owner/c.json` `x`", "1"),
      row("`owner/src/c.ts` `SLOTS`", "<!--SLOTS-->16 slots of 4 MiB"),
      row("`owner/src/c.ts` `LATER`", "<!--LATER-->3", "none (owed to `untangle/nobody`)"),
      row("`owner/src/c.ts` `MORE_S`", "<!--MORE_S-->20 s; <!--NOPE-->3; <!--MORE_S--> later"),
      row("`owner/src/c.ts` `PLAIN`", "<!--PLAIN-->5 s"),
      row("`owner/src/b.ts` `ALSO.gone`", "1"),
      row("`owner/b.json` `push.max_s`", "<!--wner/b.json:push.max_s-->30 s"),
    ], ["| `owner/src/a.ts` | `RETRY_S`, `OPEN`, `DROPPED_S` | timing |",
        "| `owner/src/a.ts` | `CODES` | codes |"]);
    const at = (line: number) => `${AUDIT_PATH}:${line}`;
    const untied = (where: string, name: string, value: number) =>
      `platform/${where}: ${name} is ${value}, in no row of the limits audit and not listed as ` +
      "no cap: give it its row, class and reason, or list it under its \"Not listed\" kind";
    const unworked = (where: string, name: string) =>
      `platform/${where}: ${name} holds a number the guard cannot work out: write it so it ` +
      "can, or list it under its \"Not listed\" kind";
    expect(check(unread, config, text, readJson, json)).toEqual([
      `${at(11)}: owner/src/a.ts TICKET_S is 30, so its figure reads 30 s, not 60`,
      `${at(12)}: owner/src/a.ts names no FLOW_S: correct or delete the row`,
      `${at(13)}: owner/src/z.ts is no file`,
      `${at(14)}: owner/wrangler.jsonc names no limits.cpu_ms: correct or delete the row`,
      `${at(15)}: names RUNS_CEILING before any file`,
      `${at(16)}: owner/src/b.ts LIMIT.most is 9, so its figure reads 9, not 8`,
      `${at(17)}: owner/src/c.ts PARSED: cannot work out its number`,
      `${at(17)}: owner/src/c.ts K.ODD: cannot work out its number`,
      `${at(18)}: owner/src/c.ts FLOWS.rows is 10, a figure the Value cell names nowhere: ` +
        "write it there as <!--FLOWS.rows-->10",
      `${at(19)}: the class "x" is none of the audit's classes (tier, vendor limit, technical ` +
        "ceiling), nor \"none (owed to `<branch>`)\"",
      `${at(20)}: owner/a.json kinds.1.push.max_s is 20, so its figure reads 20 s, not 10`,
      `${at(21)}: owner/a.json names no gone: correct or delete the row`,
      `${at(22)}: owner/c.json is no file`,
      `${at(23)}: owner/src/c.ts SLOTS is 4, so its figure reads 4, not 16`,
      `${at(24)}: untangle/nobody is owed by no unticked owed line: give it one, or class ` +
        "the row",
      `${at(25)}: <!--MORE_S--> stands before no figure`,
      `${at(25)}: <!--NOPE--> names no number the row's Where cell ties`,
      `${at(26)}: owner/src/c.ts PLAIN says no time unit, so its figure takes none, or its ` +
        "marker declares one (`@minutes`)",
      `${at(27)}: owner/src/b.ts names no ALSO.gone: correct or delete the row`,
      `${at(28)}: <!--wner/b.json:push.max_s--> names no number the row's Where cell ties`,
      `${at(28)}: owner/b.json push.max_s is 30, a figure the Value cell names nowhere: ` +
        "write it there as <!--push.max_s-->30 s",
      `${at(34)}: owner/src/a.ts OPEN is a cap (line 11) and no cap: one or the other`,
      `${at(34)}: owner/src/a.ts DROPPED_S is no number in source: delete it`,
      `${at(35)}: "codes" is none of the "Not listed" kinds (timing, protocol)`,
      untied("owner/src/a.ts:2", "ADDED", 64),
      untied("owner/src/a.ts:3", "A.MOST", 5),
      untied("owner/src/b.ts:1", "GONE_LATER", 1),
      untied("owner/src/b.ts:2", "MORE", 64),
      unworked("owner/src/c.ts:1", "PICKED"),
      unworked("owner/src/c.ts:2", "WIDE"),
      unworked("owner/src/c.ts:4", "MAX_X"),
      untied("owner/wrangler.jsonc:1", "limits.subrequests", 1000),
    ]);
  });
  it("holds every row to a number it ties, its files on the literals' owed line, or a bound " +
     "it declares none in source, by a kind the guard defines (its own, never a prototype's) " +
     "of the class the kind fixes; each file a row names is a file", () => {
    const owned = new Map([["owner/src/m.ts", [
      "export const OPEN = 7;", "export class M { fitted() { return 0; } }"].join("\n")],
                           ["owner/src/k.ts", "export class K { fitted() { return 0; } }"]]);
    const text = audit([
      row("`owner/src/m.ts` `OPEN`", "<!--OPEN-->7"),
      row("a literal, owed its name: `owner/src/m.ts` in `fitted`", "1,024"),
      row("none in source (vendor, Cloudflare): an object overloaded", "1,000 a second",
          "vendor limit"),
      row("none in source (behaviour, a queue): `owner/src/m.ts` `fitted`", "one"),
      row("a literal, owed its name: `owner/src/n.ts`", "64"),
      row("`owner/src/k.ts` `fitted`", "one"),
      row("`owner/src/m.ts` a literal in `fitted`", "1,024"),
      row("none in source (guess, a hunch): a bound", "1"),
      row("none in source: a bound", "1"),
      row("none in source (vendor, Cloudflare): `owner/src/m.ts` `OPEN`", "<!--OPEN-->7",
          "vendor limit"),
      row("none in source (constructor, anything): a bound", "1"),
      row("none in source (vendor, Cloudflare): an object overloaded", "1,000 a second",
          "technical ceiling"),
      row("none in source (standard, NIST SP 800-38D): a key's seals", "2^32",
          "vendor limit"),
      row("none in source (measured, on a template): a disk", "14 GiB", "vendor limit"),
      row("a literal, owed its name: `owner/src/gone.ts` in `fitted`", "64"),
    ], []);
    const literals = ["untangle/literals-a"];
    const owed = new Map([[literals[0]!, new Set(["owner/src/m.ts", "owner/src/gone.ts"])]]);
    const at = (line: number) => `${AUDIT_PATH}:${line}`;
    const tiesNone = (line: number) => `${at(line)}: ties no number: name its constant or key ` +
      "path, or declare \"a literal, owed its name: \" (its file on an owed line of a " +
      "LITERALS branch) or \"none in source (<kind>, <what>): \"";
    const misread = (line: number) => `${at(line)}: its declaration reads no "none in source ` +
      "(<kind>, <what>): \", a kind of vendor, measured, standard, behaviour";
    const unowed = (line: number, file: string, of = literals.join(", ")) =>
      `${at(line)}: declares a literal owed its name, but no owed line of ${of} names ${file}`;
    expect(check(owned, new Map(), text, () => null, new Map(), owed, literals)
      .filter((each) => each.startsWith(AUDIT_PATH))).toEqual([
      // A file that is none, the owed line not naming it either; a row naming only a method; a
      // row in a file the owed line names that does not declare its literal owed.
      `${at(15)}: owner/src/n.ts is no file`, unowed(15, "owner/src/n.ts"), tiesNone(16),
      tiesNone(17), misread(18), misread(19),
      `${at(20)}: declares none in source, but ties owner/src/m.ts OPEN`,
      // A prototype's key is no kind; a kind that says whose bound it is fixes the class, and
      // one that does not (measured) fixes none.
      misread(21),
      `${at(22)}: declares a vendor's bound none in source, so its class is "vendor limit", ` +
        "not \"technical ceiling\"",
      `${at(23)}: declares a standard's bound none in source, so its class is "technical ` +
        "ceiling\", not \"vendor limit\"",
      // An owed literal's file moved or deleted, though the owed line still names it.
      `${at(25)}: owner/src/gone.ts is no file`,
    ]);
    // A kind's class is named as the audit names it: an audit that renames it fails by name.
    expect(check(new Map(), new Map(), audit([], []).replace("- **vendor limit**: a vendor's.",
                                                             "- **provider limit**: renamed.")))
      .toEqual(["NONE_IN_SOURCE's vendor fixes the class \"vendor limit\", none of the " +
                "audit's classes: name it as the audit does"]);
    // With no owed line, the literal's row is owed by none.
    expect(check(owned, new Map(), text, () => null, new Map(), new Map(), literals)
      .filter((each) => each.startsWith(AUDIT_PATH))[0]).toBe(unowed(12, "owner/src/m.ts"));
    // With no branch owing literals, it says that owing one needs a branch put in LITERALS.
    expect(check(owned, new Map(), text, () => null, new Map(), owed, []))
      .toContain(unowed(12, "owner/src/m.ts", "a branch put in LITERALS, which names none now"));
  });
});
