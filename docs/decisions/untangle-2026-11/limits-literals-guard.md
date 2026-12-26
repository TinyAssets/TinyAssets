# limits-literals-guard as built (2026-12-19)

`untangle/limits-literals-guard`, the last owed line of `limits-literals.md`: research first
(Fact 14) on the limits guard reading the literal positions (a call, a comparison, a default,
a quantifier: its net and the numbers it ignores), then the guard failing an unnamed literal
cap in any file, so a new one is no longer the reviewer's to find. Owed by the commitments
table's `limits` row. Read at main 41cc0dc6e (#6124).

## Research (Fact 14)

What decided the build, each claim about our code read at that commit:

- **The parser.** The guard already reads source with the TypeScript compiler API
  (`typescript` 6.0.3, the ci workspace's; `ci/kit/sources.ts` `parse`), syntax only. A
  literal's position is syntax, but whether a call's argument bounds anything is the callee's:
  `printable(v, 128, ...)` and `failure(c, 404, ...)` read alike. Resolving callees by syntax
  reaches module functions through imports, and misses the closures `sources/src/check.ts`
  calls through `const check = checker(id)` (`check.strings`, `argv`), which hold most of its
  counts. TypeScript's checker resolves each call to its declaration
  (`getResolvedSignature`). A program of Worker and runner source alone (345 files, each a
  root, no package followed: `noResolve`) with the language's library builds in about 2 s
  here; without the library `check.strings` resolved to nothing. Its test runs in 2 to 4 s
  locally against the ci project's 14 s budget (`ci/budgets.json`, 4,943 ms slowest).
- **The positions, counted.** A scan of Worker and runner source (`sources()`) found 2,502
  number literals in a call, a comparison, a default or a quantifier: 1,103 are 0, 362 are 1,
  126 are -1; 139 are spelled in hex, octal or binary (file modes, character ranges, bits).
  Of the rest: 339 call arguments, mostly HTTP statuses (82, to `failure`, `answer`, `plain`,
  `page`, `oauthError`, `refuse`), ids' sizes (54, `randomHex`, `randomBytes`), buffers' sizes,
  radixes and timers, with the validators' widths among them; 523 equalities (codes, exact
  shapes); 136 ordering comparisons, of which about 60 are character codes
  (`contract/src/encoded.ts`, `contract/src/sync-ignore.ts`), about 30 statuses, and 42 are
  against a measure (`.length`, `codePoints(v)`), which hold every comparison cap the logs
  list; 51 exact quantifiers (`{64}`, a digest's) and 125 ranges; 12 defaults.
- **What every listed cap looks like.** Each cap `limits-literals.md` and `limits-guard.md`
  name is a literal bounding a measure: a comparison with one (`text.length <= 128`), a cut's
  end (`error.slice(0, 256)`), a range quantifier (`{1,200}`), or a validator's argument whose
  parameter its function compares, cuts at or builds a quantifier of (`printable(v, 128)`,
  `check.strings(..., 8)`, `fitted(t, 1024)`), or such a parameter's default
  (`max = 64`).
- **Others' nets.** ESLint's `no-magic-numbers`
  (https://eslint.org/docs/latest/rules/no-magic-numbers, read 2026-12-19) fails every
  number outside a constant, with an `ignore` list of values and switches for contexts
  (`ignoreArrayIndexes`, `ignoreDefaultValues`, `ignoreClassFieldInitialValues`);
  typescript-eslint's adds `ignoreEnums`, `ignoreNumericLiteralTypes`,
  `ignoreReadonlyClassProperties` and `ignoreTypeIndexes`
  (https://typescript-eslint.io/rules/no-magic-numbers/, read 2026-12-19). Neither reads what
  a number bounds, so here it would fail about 900 sites, mostly statuses, modes and ids, each
  then allowed one by one: a per-site list beside the audit, which the limits guard keeps
  none of.

## Research: a held value read backwards (review 6140f)

Reviews 6140c to 6140f each found one more place a held cap escapes. The fifth (6140f): a
public field or parameter property read outside its class (`l.name`, `fit.max`, and in Worker
source `doors/src/kit.ts`' `Headed`), a destructured local (`const { most } = o`), a class
body's array element (`this.#caps[0]`). Read at 9d01efdb2 before rebuilding:

- **What the forward net misses, and why.** It starts at the literal and climbs to the name
  that holds it (`holder`), then guesses where that name is read (`scopeOf`: the function, the
  class, the file) and searches that scope for uses by symbol (`naming`). Every miss in those
  rounds is a use outside the guessed scope, or a use whose symbol is not the holder's: a
  field read through an instance (`l.name` is outside `Limits`), a binding element (`most` in
  `const { most } = o` is a new symbol), a shorthand field (`{ max }`), an element
  (`caps[0]`), an import. The guess is the bug: a scope has to be right for every kind in
  every place, and each review found a place it was not.
- **The checker resolves a use to what it names.** The other direction needs no scope: start
  at each place a value bounds (an order with a measure, a cut's end, a clamp, a quantifier)
  and resolve the operand there. `checker.getSymbolAtLocation(node)` gives the symbol an
  identifier, a property access's name (`l.name`, `this.#o.most`) or a private name names;
  `checker.getAliasedSymbol` follows an import; `symbol.valueDeclaration` (or
  `declarations[0]`) is the declaration. Probed on TypeScript 6.0.3: `l.name` and
  `this.#caps` resolve to their `PropertyDeclaration`, `r.most` to the constructor's
  `Parameter`, `o.top` (`Object.freeze({ top: 5 })`) to its `PropertyAssignment`, `o.max`
  (`{ max }`) to a `ShorthandPropertyAssignment`, which
  `checker.getShorthandAssignmentValueSymbol` takes to the parameter `max`, and a
  destructured `most` to its `BindingElement`, whose source field
  `checker.getPropertyOfType(checker.getTypeAtLocation(pattern), "most")` resolves to the
  `PropertyAssignment` `most: 72`. An element (`caps[0]`) is its array's: the object
  resolved, then the element its literal index names. The declaration's initializer is the
  value, read down by the same climb (`carries`). A declaration at a module's top is the
  audit's (or module-state refuses it), so the read stops there; anywhere else it is read,
  whatever scope it sits in. Assigned again is one index of every assignment's target in the
  source, resolved the same way, so it needs no scope either.
- **A parameter is the one place read forwards.** A parameter's value comes from its callers
  (`new Fit(undefined, 128)`), which resolving the use cannot reach. Each call's signature
  resolves to its declaration (`checker.getResolvedSignature`, as today), so an index of
  every call's arguments by parameter is made once, and a parameter resolved at a bound
  reads its default and each argument.
- **What stays owed.** A function's result (`make`'s 640: a call is no declaration); a field
  assigned only in the constructor (`Late`'s `this.#max = 999`: no initializer to read); a
  value held in a name assigned again (an accumulator's start); an element read at an index
  no literal spells (`caps[i]`); a field of an object passed to a parameter typed apart from
  it (`typed`'s 777: the use resolves to the type's `PropertySignature`); a destructured
  parameter's callers' objects; a value changed by a method rather than an assignment
  (`caps.push`, `Object.assign`).

## Research: every read and every call, closed (review 6140g)

Review 6140g accepted the backward shape and found five more escapes: a field read by a
string key (`o["most"]`), a field read through an interface (`l: L`), and three callers the
name index missed (an inherited constructor, a destructured rename, an overload). The
binding table closed the declarations; nothing closed the two other sets the read walks. So
both are listed here from the compiler, before building, each kind followed or owed by name
with a fixture line (`w/src/d.ts` in the net fixture, or the line named).

**The reads.** The read starts at an expression and must reach a value. TypeScript 6.0.3
counts 48 of its 360 `SyntaxKind`s as expressions (`ts.isExpression`, probed on a node of
each kind). Each, by what it can name:

| Expression kind | What the read does | Fixture |
|---|---|---|
| `NumericLiteral` | the literal: a cap where counted | throughout |
| `Identifier` | resolved to its declaration (`getSymbolAtLocation`, an import followed by `getAliasedSymbol`) | `most`, `own` |
| `PropertyAccessExpression` (with `?.`, `this.`, `super.`, a namespace's `ns.x`) | its name resolved the same way | `l.name`, `this.#o.most`, `dee.default` |
| `PrivateIdentifier` | only as a property access's name, above | `this.#most` |
| `ElementAccessExpression`, an index of a literal type (`"most"`, `` `most` ``, `0`, a `const` holding one, an enum member) | the field its type names on the object's type (`getTypeAtLocation`, `getPropertyOfType`), else the element of the array the object holds | `o["most"]`, `o[key]`, `caps[0]` |
| `ElementAccessExpression`, any other index | since `limits-guard-bounds.md`: each member of a union of literals, and for a wider key every element or field of the list or record the object's name holds (`fieldsAt`) | `caps[i]`'s 170 |
| `ParenthesizedExpression`, `AsExpression`, `SatisfiesExpression`, `NonNullExpression`, `TypeAssertionExpression` | its operand (`carries`) | `(max as number)!` |
| `PrefixUnaryExpression` `-`, `+` | its operand | `-low` |
| `PrefixUnaryExpression` `!`, `~`; `PostfixUnaryExpression`; `TypeOfExpression`, `VoidExpression`, `DeleteExpression` | none: no number carried, or a bit or a mutation | |
| `BinaryExpression` `+ - * / ** <<`, `??`, `\|\|`, `&&` | its operands (`carries`) | `64 - 1`, `max ?? 99` |
| `BinaryExpression` `,` | its right operand, the comma's value | `(v.trim(), 54)` |
| `BinaryExpression` `=` | its right operand, the assignment's value | `(x = 58)` |
| `BinaryExpression`, any other operator (`%`, bits, a compound assignment, a comparison) | none: no bound carried (decision 4's climb) | |
| `ConditionalExpression` | its branches | `wide ? max : 8` |
| `CallExpression`, `Math`'s rounding | its first argument | `Math.floor(max / 2)` |
| `CallExpression`, any other; a getter's read | since `limits-guard-bounds.md`: its declaration's returns, as alternatives (`returns`) | `Got`'s 180, `limit`'s 202 |
| `TaggedTemplateExpression` | since `limits-guard-values.md`: a call of its tag, each template span an argument after the strings (`callers`) | `tag`'s 326 |
| `AwaitExpression`, `YieldExpression` | none: a promise or a generator's input, a call's result above | |
| `NewExpression`, `ArrowFunction`, `FunctionExpression`, `ClassExpression`, `ObjectLiteralExpression`, `ArrayLiteralExpression` | none as a number: a record is read through its field or element above | |
| `StringLiteral`, `NoSubstitutionTemplateLiteral`, `TemplateExpression`, `RegularExpressionLiteral` | none: text (a quantifier is read from the pattern) | |
| `BigIntLiteral`, `TrueKeyword`, `FalseKeyword`, `NullKeyword`, `ThisKeyword`, `SuperKeyword`, `ImportKeyword`, `MetaProperty` | none: no length's bound | |
| `SpreadElement`, `OmittedExpression` | none: no value of their own | |
| `ExpressionWithTypeArguments` | none: a heritage clause's or an instantiated function, no number | |
| `JsxElement`, `JsxSelfClosingElement`, `JsxFragment` | none: no TSX in Worker or runner source | |
| `PartiallyEmittedExpression`, `CommaListExpression`, `MissingDeclaration` | none: the compiler's own, never parsed | |

A read that reaches a declaration takes the binding table (decision 4), with one more rule
for a member: a field read through a class or an interface (`b.most`, `l.name`) may hold
the value of a class that extends or implements it, so the same-named member of every such
class, at any depth, is read too (`Over`'s 112 and `Deeper`'s 116 through `Base`, `Named`'s
120 through `L`).
An object literal typed as the interface is read since `limits-guard-bounds.md`, with the
object typed apart from its parameter (`typed`: `typedL`'s 190).

**The calls.** A parameter's callers are found by the names its function may be called by,
each call confirmed by the checker (`getResolvedSignature`, about 2 s cheaper than resolving
every call). Every way a function can be named at a call:

| Named by | Followed | Fixture |
|---|---|---|
| its own name (a function, a method, a class for its constructor) | yes | `printable(value, 128)`, `new Fit(...)` |
| its holder's name (`const f = () =>`, `{ strings: () => }`, a field) | yes | `pack`, `check.strings` |
| a copy: `const g = f`, `{ s: f }`, `{ f }` | yes, each confirmed to resolve to it | `say` |
| an import or a re-export, renamed or not, a default import, of an anonymous default export too (`export default (v, max) =>`) | yes | `print`, `own`, `fits('', 132)` (review 6140h) |
| a namespace's member (`ns.f`) | yes: its own name | |
| a member called by a key (`check["strings"](v, 8)`) | yes: by every field its key's type admits (`fieldsAt`; by its string-literal type alone in review 6140h, a union's or a wider key's since `limits-guard-bounds.md`) | `keyedCheck['strings']('', 12)`, `pick[kind](v, 14)` |
| a destructured rename (`const { strings: texts } = check`) | yes: the binding's source field confirmed | `texts('', 8)` |
| a subclass's constructor, inherited (`new Big(52)`) or by `super(...)` | yes: each class extending its class, at any depth | `new Big(52)`, `new Bigger(62)`, `super(56)` |
| an overload's signature | yes: the declaration with a body among its symbol's; a constructor's, the class's constructor with a body (review 6140h) | `over('', 46)`, `new Ctor(36)` |
| a function value: a parameter's, a returned function (`f(150)`) | since `limits-guard-values.md`: each call through a holder the function's value is handed to (`callers`) | `apply`'s 150, `maker()`'s 314 |
| an element's function (`[printable][i](v, 8)`) | since `limits-guard-bounds.md`: the function each element the key admits names | `fits[i]!(v, 226, 'x')` |
| `.call`, `.apply`, `.bind` | since `limits-guard-values.md`: `.call`'s arguments after the first, `.apply`'s list, `.bind`'s bound first (`callers`) | `printable.call(null, v, 160)`, `bound(324, 'x')` |
| an interface's or a type's method (`o.agentsAt(...)`) | since `limits-guard-values.md`: the member an object's field or a class's member is given as (`givenAs`) | `f.fits('', 318)`, `o.agentsAt(1, 320)` |
| a decorator, a getter, JSX | none: no number argument a bound takes, or no TSX | |

## What was built

- **The net** (`platform/ci/guards/limits.test.ts` `literalCaps`): a number literal of 2 or
  more, spelled in decimal, is a literal cap where its value bounds a measure. Its value is
  what carries it (`climbed`, decision 4: `64 - 1`, `wide ? max : 8`, `max ?? 99`); a figure
  that offsets or scales another value (`max - 2`, `v.length - 3`) is none. The net reads
  backwards (review 6140f, its research above): from each place a value bounds, each name or
  field in the value is resolved by the checker to its declaration, wherever it sits, and the
  value that declaration holds is read the same way: a name's or field's initializer, an
  element or field an index of a literal type names, a destructured name's default and source
  field, each heir's field read through a base or an interface, a parameter's default and its
  callers' arguments; a declaration at a module's top is the audit's (`audits`), and one
  assigned again holds nothing. Every expression kind and every way a call can name a
  function is listed, followed or owed (review 6140g, its research above). It bounds where it is compared by order
  with a `.length`, `.size` or `.byteLength`, a call's result, a constant holding one, or a
  value carrying one (`a.length + b.length`, `Date.now() - started`); the
  end of a `.slice`, `.substring` or `.subarray`; an argument of `Math.min` or `Math.max`; a
  bound of a range quantifier in a pattern literal or `RegExp`'s text, its strings joined as
  a template's or a `+`'s, each value joined in a hole the value's own reading covers; or the
  argument or
  default of a parameter its function, in Worker or runner source, bounds by: its value,
  climbed the same way (`room - 1`, `Math.floor(max / 2)`), compared by order, cut or clamped
  at, joined into a range quantifier by a template or a `+`, or passed to such a parameter of
  another; each call resolved by the checker (`programOf`). Each finding names
  its file, line, figure as spelled and what it bounds
  (`owner/src/export.ts:312: 128 is compared with text.length`).
- **The exit** (`unnamedCaps`): a finding passes only in a file an unticked owed line of a
  `LITERALS` branch names in backticks: `untangle/limits-literals-rest`, `-frozen` and
  `untangle/model-pattern-match`, the three lines that owe literals their names. A branch in
  `LITERALS` no unticked line owes fails, so the PR that ticks the last one takes it out.
  `LITERALS`, one branch before, is that list for the audit's owed-literal rows too. A
  Worker or runner file such a line names that holds no finding fails too (review 6140): a
  path a line names for another reason, as `-frozen` named the contract's limits module, the
  place its widths go, excused the next cap written there; and a file cleaned stays on the
  line no longer.
- **Today's tree**: 287 findings in 77 files, every one in a file those lines name: the frozen
  widths' seven files on `-frozen` (closed re-scoped and owed anew, its destination named in words),
  `sources/src/ranking.ts`' 256 on `model-pattern-match`, the rest on `-rest`, which then listed its
  files (#6163 has since split it by workspace). Review 6140's two shapes added four:
  `owner/src/pages.ts`' `room - meta + 2 < 2` twice, `owner/src/files.ts`' `room < 8` (a constant
  holding a difference of measures) and `sandbox/runner/core/pid-lock.ts`' `{1,2}`, the last file
  then on `-rest`. Review 6140b's climb added six, all in files `-rest` named then:
  `doors/src/e2b-hooks.ts`' `31 * 86_400_000` and `16 * 1024 * 1024` (each figure binds `count`'s
  bound) and `sandbox/runner/core/install.ts`' `kind === "folder" ? 1 : 2`: 287 in 77 files. Review
  6140c's local names added one, a real cap in a file `-rest` named then:
  `owner/src/sandbox-time.ts`' `const days = request?.days ?? 31`, a day count's default checked
  against `DAYS_KEPT`: 288 in 77. Review 6140d took it out again: compared only with `1` and
  `DAYS_KEPT`, no measure, it is no cap in place (`days > 31` is not one), so not held either: 287
  in 77. The kinds 6140d added to the net (a class's instance field, an object literal's field in a
  function, a module's destructured default) find nothing on today's tree, nor do 6140e's scopes (a
  parameter property, a local enum or class's static, an instance field's record): 287 in 77. Review
  6140f's backward read finds the same 287 in 77, finding for finding (both nets' findings dumped
  and compared): no field or parameter property on today's tree is read outside its class holding a
  cap, nor a destructured local, an element, a shorthand field or a default export. Its tree test
  takes 3.4 to 3.8 s here against the old net's 1.3 to 1.6 s (the ci project's budget is about 14 s
  a test, `ci/budgets.json`); a parameter's callers are found by the names its function may be
  called by, the checker confirming each, since resolving every call's signature up front took about
  2 s more. Review 6140g's closure (its research above) finds the same 287 in 77 again, compared the
  same way. Its reads and names cost no measurable time: the heritage clauses and the destructured
  renames join the one syntax pass that indexes calls, and the checker runs only for what a read
  reaches (a key's type, a base's or an interface's heirs, an overload's declarations).
  `literalCaps` took 3.5 to 4.0 s on the tree against 3.5 to 3.6 s before it, within one run's
  noise.
- The audit's intro, the commitments row and the guard's header say the same.

## Decisions

1. **A cap is what bounds a measure, not where a literal stands.** Every listed cap bounds a
   measure, and every number the four positions hold that bounds none is a code, a mode, an
   id's size or a position. So the net is the bound, and what it ignores follows: 0 and 1
   (every range's ends), a hex, octal or binary spelling (bits, a mode, a code unit), an
   equality (a code or an exact shape), an exact quantifier (a shape), a comparison with
   what is no measure (`status >= 400`, `c < 55296`), and a library call's argument but a cut's
   end and a clamp (its own parameter: a radix, a buffer's size, a timer).
2. **The checker resolves callees.** A syntax-only resolver would need its own inference of
   `checker(id)`'s returned object to reach `check.strings`; the checker is the language's
   own, in the workspace already, at about 2 s a run. It reads Worker and runner source only:
   a package's or the library's declaration is never ours to bound.
3. **Shapes the net finds are named too.** The net finds some literals that bound no caller:
   a digest's prefix (`sha256Hex(x).slice(0, 32)`), a date's parts, an address's octets
   (`\d{1,3}`), a tuple's arity (`args.length > 2`). Each is a number with a reason, so it is
   named like every other: a constant the audit's Not caps lists under its kind, or written
   with no figure (`\.\.?` for `\.{1,2}`). No rule here tells them from caps, which is the
   reviewer's call it was before.
4. **What the net cannot see is owed, not guessed.** A literal compared with a name the net
   does not read as a measure (a parameter, a `let`, a callback's index: `owner/src/files.ts`'
   tags, `index < 16`), a bound passed through an interface's method or into SQL
   (`o.agentsAt(epoch, 4)`, a `LIMIT ?`), and a pattern whose text a constant holds before
   `new RegExp`. A cap the net cannot see is owed on `untangle/limits-guard-bounds`, below,
   by file and in words, never on a `LITERALS` line, whose file the stale rule (decision 5)
   clears once its seen caps are named (review 6140a): so `owner/src/files.ts`' two. Review
   6140 found two more it neither read nor owed: arithmetic over a measure
   (`a.length + b.length > 4096`) and a pattern's text joined by `+`
   (`sandbox/runner/core/pid-lock.ts`). Both are read now: a sum, difference or product with
   a measure operand is a measure, and a `+` joins a pattern's text as a template does.
   One rule reads both joins (review 6140a, `quantified`): the text's parts joined, each
   value in a hole, and a value is a quantifier's bound where the text before it opens one
   (`{1,`, `{`) and the text after closes it (`}`, `,8}`): a number joined in is found
   (`"{1," + 64 + "}"`), a parameter so joined is a bound (`"{1," + max + "}"`), and a
   figure after a hole (`{${n},8}`) is read too; an exact quantifier so joined (`{${n}}`,
   `"{" + 64 + "}"`) is a shape, as decision 1 says (review 6140b): a comma on one side.

   **The value climb, which ends the class (review 6140b).** Each round found one more shape a
   value reaches a bound through (`room - 1`, `"{1," + (max - 1) + "}"`, `max - 2`), so one
   rule reads them all: `carries(parent, child)`, read down from where a value bounds
   (`value`, review 6140f) and by `measure`, and climbed up from a literal only to say where
   it stands (`climbed`). Its check, each parent kind:

   | Parent | Climbed | Why |
   |---|---|---|
   | parentheses, `as`, `satisfies`, `!`, `<T>` | yes | the same value |
   | `+ - * /` on numbers | yes | the value changed: `room - 1` bounds where `room` would |
   | `**`, `<<` | yes | a size spelled in figures (`2 ** 10`, `1 << 12`) |
   | unary `-`, `+` | yes | a sign |
   | a conditional's branches | yes | either is the value (`wide ? max : 8`); not its test |
   | `??`, `\|\|`, `&&` | yes | either side is the value (`max ?? 99`) |
   | `Math.floor`, `ceil`, `round`, `trunc` | yes | the value rounded |
   | a template span, a text's `+` | handed to `quantified` | text: the value bounds where the text spells a range around it |
   | `%` | no | a remainder: a phase under its divisor (`v.length % 10`), no bound |
   | `& \| ^ ~ >> >>>` | no | bits and masks, as a hex spelling is |
   | `Math.min`, `Math.max` | no | a clamp: its argument is a bound already (`CLAMPS`); since `limits-guard-bounds.md`, beside a measure, as an order's side |
   | any other call | no | the callee's parameter, whose callers' arguments `passed` reads |
   | a name that holds the value | the binding-kind check below | |
   | the right side of `,` or `=` | yes (review 6140g) | the expression's value: `(v.trim(), 54)`, `(x = 58)` |
   | `++`, `--`, `void`, `typeof` | no | no number carried |

   A literal is a cap only where every operand the climb combines it with is a figure too
   (`64 - 1`, `12 * 2`): beside another value it is an offset or a ratio (`max / 2`,
   `v.length - 3`). Measured on today's tree, dropping that rule fails 12 sites in files no
   line owes, all offsets, ratios and units (`job.time / 1000`, `at + 2`, `3 * chain.length`,
   `wait * 2`).

   **Where a value can be held: the binding check, by kind (reviews 6140d to 6140f).**
   Rounds 6140c to 6140e each found one more place a cap can be held, first by kind (a local,
   a const enum's member), then by where the kind sits (a parameter property, a local enum, an
   instance field's record), so 6140e listed the places from the compiler on two axes, kind
   by scope. Review 6140f found the scope axis was the bug (the research above): read
   backwards, a read resolves to its declaration wherever both sit, so scope decides one thing
   only, and the table is by kind. The kinds: `ts.SyntaxKind` (TypeScript 6.0.3, 396 names)
   filtered for every kind that can bind a name or a slot to a value (names ending in
   Declaration, Assignment, Member, Element, Parameter, Specifier, Signature, Clause, Import,
   Export, Attribute, Property or Binding: 69), each read for whether it holds a runtime
   value, and the two places a value is bound without a declaration (an assignment's target,
   a function's result).

   The one thing scope decides: a declaration at a module's top (a name the top binds, a
   static of a class there, a member of an enum there, a field or element of a record one of
   those holds) is the audit's to read (`UNIT`, `HALF`, `Width.Name`, `Q.MOST`, `LIMITS.most`,
   `PAIR.0`), or module-state's to refuse (a `let`, a mutable static, a plain enum, a static
   block, a namespace), so the net stops there (`audits`; it leaves `Box.KEPT` and
   `Top.R.most`'s 77). The audit reads a plain name only, so a top destructured default
   (`deep = 4096`) and a default export are the net's. Any declaration assigned again held
   nothing: `=`, `+=`, `++`, a place in a destructuring assignment, a `for` target, or an
   element's assignment (its array's), each target resolved as a read is (`assigned`); since
   `limits-guard-values.md`, each later `=`'s value is read, a running value's start none and
   its step where it bounds (`given`), as the table's row says. Every other declaration, with
   its fixture line in `limits.test.ts`' net fixture (`w/src/c.ts`, `w/src/a.ts`):

   | Kind (`SyntaxKind`) | What the net reads | Fixture |
   |---|---|---|
   | `VariableDeclaration`, never assigned again | its initializer | `most = 4096`, `let bytes = 64`, `wide = 64 * 1024`, the destructured source `o` |
   | any declaration assigned again | since `limits-guard-values.md`: each later `=`'s value, an alternative to its initializer; a running value's start none (an accumulator's), its step where it bounds | `({ bytes: b } = next)`'s 24, `lim`'s 332 and 334, `first += 352`; `grown`, `[a] = [...]`, `Box`'s `grown += 1` none |
   | `VariableDeclaration` in `for`/`catch`, no initializer | none to hold | |
   | `Parameter`, a parameter property too | its default and each caller's argument, wherever it is read | `max = 1024`; `Fit`'s `max = 64` and `new Fit(undefined, 128)`; `r.most` outside `Room`, its `new Room(48)` and `super(56)` |
   | `BindingElement` | its default; outside a parameter, its source's field (`getPropertyOfType`) or element | `deep = 4096`, `lim = 333`, `most = 9`; `const { most } = o`'s 72 |
   | `EnumMember` | its initializer | `W.N`'s 128, `P.Q`'s 96 |
   | `PropertyDeclaration`, a local class's static or an instance field, private or not | its initializer, wherever the field is read; read through a base, each subclass's field of that name too (`overriding`) | `#most = 512`, `wide = 2048`, `l.name`'s 128 outside `Limits`, `K.MOST`'s 256, `K.LEAST`'s 3; `b.most`'s 112 and 116 |
   | `PropertyDeclaration` with no initializer, assigned only in the constructor | since `limits-guard-values.md`: each value an `=` gives it (`given`) | `Late`'s `this.#max = 999` |
   | `PropertyAssignment` | its initializer, the field read through the object's type | `o.most`'s 300, `#o.most`'s 300 |
   | `PropertyAssignment` in an object passed to a parameter typed apart from it | since `limits-guard-bounds.md`: the read resolves to the type's `PropertySignature`, given each object's field whose contextual type's field it is (`typed`) | `typed`'s 777 |
   | `ShorthandPropertyAssignment` (`{ max }`) | the name it copies (`getShorthandAssignmentValueSymbol`) | `pack`'s 55 |
   | an `ArrayLiteralExpression`'s element, or a field read by an index | the field or element an index of a literal type names (`getTypeAtLocation`); at any other index, since `limits-guard-bounds.md`, each the key's type admits (`fieldsAt`) | `caps[0]`'s 128, `this.#caps[0]`'s 160, `o['most']`'s 88, `o[key]`'s 92, `caps[i]`'s 170 |
   | `PropertySignature` of an interface | each implementing or extending class's field of that name, at any depth (`overriding`); since `limits-guard-bounds.md`, each object literal's field typed by it (`typed`) | `l.name`'s 120 through `L`; `typedL`'s 190 |
   | `ExportAssignment` (`export default 8192`) | its expression, read through an import | `own`'s 8192 |
   | `ImportSpecifier`, `ImportClause`, `NamespaceImport`, `ExportSpecifier`, `ImportEqualsDeclaration` | an alias, followed to its declaration (`getAliasedSymbol`); a function so renamed is found at its calls (`copies`) | `own`; `print` and `say` calling `printable` |
   | a function's, method's, getter's or arrow's result | since `limits-guard-bounds.md`: the call's resolved declaration's returns (`returns`) | `Got`'s 180, `limit`'s 202 and 206 |
   | `SpreadElement`, `SpreadAssignment` | no name: the spread value's own row | |
   | `ClassStaticBlockDeclaration` | its assignments; since `limits-guard-values.md`, each value its `=` gives a field, read as any later `=`'s (`given`) | |
   | `JsxAttribute` | none: no TSX in Worker or runner source | |
   | `TypeParameter`, a type literal's `PropertySignature`, `MethodSignature`, `IndexSignature`, `CallSignature`, `ConstructSignature`, `TypeAliasDeclaration`, `InterfaceDeclaration`, `NamedTupleMember`, `ImportType` | none: types, no runtime value | |
   | `FunctionDeclaration`, `MethodDeclaration`, `ClassDeclaration`, `ModuleDeclaration` | a function, a class or a namespace, no number (its result above) | |
   | `JSDoc*` | none: comments | |

   A held literal bounds as it would in place (review 6140d): an order counts only with a
   measure on its other side, so `const code = 400; status >= code` is no cap, as
   `status >= 400` is none. A parameter's default is read as its parameter is.
5. **Owed by file, as the rows are, and only a file that holds one.** A finding passes in a
   file an open `LITERALS` line names, as a row's owed literal does: the line's done is the
   guard passing with it ticked, so a cap added to such a file while it is open is still that
   line's to name, and nothing passes after it closes. A file-and-figure exit would copy the
   guard's findings into prose. A line reads every code span, so a source file it names
   with no finding is a stale or borrowed excuse, and fails (review 6140): one rule, which
   keeps each line's list true as its files are cleaned.
6. **Today's tree only.** The audit's check also runs on the tree the cutover leaves, where
   its moves re-point every source; owed lines are decision logs, which the move keeps as
   written, so a moved owed file would read as unowed there. The cutover's code edits are
   checked on the tree of the change that makes them, as every change is.
7. **`spelledFigures`' bounds wait.** They read refusals' text, another mechanism from the
   literal net; they go to `untangle/limits-guard-bounds` with the net's own (below).

## Checked and left

- Retro-check (Fact 17): the 18 open PRs at 41cc0dc6e, their added Worker and runner lines
  searched for a cap's shapes (a measure compared, a cut, a quantifier, a clamp). One adds
  figures: #6137 (`untangle/run-answer-length`) spells `1572864` and `71303168` in SQL text,
  which no net reads (a string); owed below. The rest add none. Built work the net changes is
  the owed lines here.
- A finding's `how` names the callee by its declaration (`binds printable's bound max`), so a
  rename moves the message, never the net.

## Mutations

The tests failed first, before the build: the three new tests, `literalCaps is not defined`.
Then each mutation, run once on the built tree, restored after:

| Mutation | Result |
|---|---|
| any ordering comparison read, measure or not | fails: the tree test, `contract/src/refusal.ts:487: 500 is compared with (refusalOf(error)?.status ?? 500)` and statuses, character codes; the fixture's `code >= 400`, `c < 55296` |
| hex, octal and binary spellings read | fails: the tree test, `contract/src/encoded.ts:38: 0xd800 is compared with c`; the fixture's `0x10` cut |
| no call binding a bound parameter | fails: the fixture, `printable`'s 128, `cut`'s 80, `passes`' 64, `Clamp`'s 16, `pattern`'s 32 unfound |
| a parameter passed on to another bound not followed | fails: the fixture, `w/src/a.ts:6 64 binds passes's bound most` unfound |
| an escaped `\{1,8}` read as a quantifier | fails: the fixture, `w/src/a.ts:14 8 bounds a quantifier {1,8}` found |
| a constant holding a measure not followed | fails: the fixture, `w/src/a.ts:10 512 is compared with n` unfound |
| an equality read | fails: the tree test, `desktop/runner/link.ts:189: 1006 binds #closed's bound code`; the fixture's `value.length === 64` |
| no default read | fails: the fixture, `max = 1024` and `most = 9` unfound |
| no cut read | fails: the fixture, three cuts unfound; the exit's test, `w/src/b.ts`' 64 |
| the owed exit dropped | fails: the tree test, 281 findings, first `contract/src/acts.ts:29: 64 bounds a quantifier {1,64}` |
| the stale-branch check dropped | fails: the exit's test, the three `LITERALS names ..., which no unticked owed line owes` unfound |
| `untangle/model-pattern-match` out of `LITERALS` | fails: the tree test, `sources/src/ranking.ts:85: 256 is compared with entry["model"].length` |
| `wide = (v) => v.length > 300` added to `contract/src/checks.ts`, no line owing it | fails: the tree test, `contract/src/checks.ts:98: 300 is compared with v.length` |
| (review 6140) arithmetic not read as a measure | fails: the fixture (the tree test passes: `owner/src/pages.ts` and `owner/src/files.ts` hold other caps), `a.length + b.length`'s 4096, `Date.now() - started`'s 30_000 and `a.length * 2`'s 9 unfound |
| (review 6140) a `+`-joined pattern's strings not read | fails: the fixture, `w/src/a.ts:25 2 bounds a quantifier {1,2}` unfound; the tree test, `sandbox/runner/core/pid-lock.ts`, on `-rest`, then holding no literal cap |
| (review 6140) the stale-excuse rule dropped | fails: the exit's test, `w/src/limits.ts`, named only as where widths go, passes |
| (review 6140) `-frozen`'s old line kept open, `contract/src/limits.ts` in a code span | fails: the tree test, `platform/contract/src/limits.ts: an open owed line of untangle/limits-literals-frozen names it, but it holds no literal cap` |
| (review 6140a) `bounding` reads no `+` join | fails: the fixture, `w/src/a.ts:28 32 binds joined's bound max` unfound |
| (review 6140a) `literal` reads no value joined in | fails: the fixture, `{1,64}`'s 64 (`+`) and `{1,48}`'s 48 (a template) unfound |
| (review 6140a) a hole no quantifier's bound | fails: the fixture, `{…,8}`'s 8 and `{…,6}`'s 6 unfound |
| (review 6140a) a `+`'s parts not joined | fails: the fixture, `{1,2}`, `joined`'s 32, `{1,64}` and `{…,8}` unfound; the tree test, `sandbox/runner/core/pid-lock.ts` then holding no literal cap |
| (review 6140a) each part matched alone, as before | fails: the fixture, `{…,8}`'s 8 and `{…,6}`'s 6 unfound |
| (review 6140b) arithmetic not climbed | fails: the fixture, `short`'s 80, `fewer`'s 65, `twice`'s 32, `half`'s 200, `plusOne`'s 70, `64 - 1`, `2 ** 10`, `1 << 12`, `(12 * 2)` and the measures' 4096, 30_000, 9 unfound |
| (review 6140b) `??`, `\|\|`, `&&` not climbed | fails: the fixture, `orElse`'s 60, `max ?? 99`'s 99, `n && 30`'s 30 unfound |
| (review 6140b) a conditional's branches not climbed | fails: the fixture, `pick`'s 40 and `wide ? max : 8`'s 8 unfound |
| (review 6140b) a rounding call not climbed | fails: the fixture, `half`'s 200 unfound |
| (review 6140b) a sign not climbed | fails: the fixture, `under`'s 3 unfound |
| (review 6140b) `**`, `<<` not climbed | fails: the fixture, `2 ** 10`'s 2 and 10, `1 << 12`'s 12 unfound |
| (review 6140b) a text's `+` climbed as arithmetic | fails: the fixture, `joined`'s 32, `{1,64}`, `fewer`'s 65, `{1,(12 * 2)}` unfound |
| (review 6140b) no comma asked of a joined quantifier | fails: the fixture, `hex`'s 64 and `"{" + 64 + "}"` found |
| (review 6140b) an offset of another value read as a cap | fails: the fixture, `v.length - 3`, `max * 2`, `max / 2` found; the tree test, 12 offsets in unowed files |
| (review 6140b) `measure` reads no carried operand | fails: the fixture, 4096, 30_000 and 9 unfound |
| (review 6140c) local names not followed | fails: the fixture, `most`'s 4096, `bytes`' 64, `wide`'s 64 and 1024, `held`'s 120 unfound |
| (review 6140c) a reassigned `let` read as holding its value | fails: the fixture, `grown`'s 8 found; the tree test, `contract/src/encoded.ts:132: 2 is held by used` |
| (review 6140c) a module's constant read as local | fails: the tree test, 47 module constants the audit ties found (`contract/src/paths.ts:36: 255 is held by MAX_NAME_BYTES`) |
| (review 6140d) a const enum's members not read by the audit | fails: the audit's fixture, `owner/src/c.ts Width.Name 128` unfound |
| (review 6140d) a class's instance field not a holder | fails: the fixture, `#most`'s 512 and `wide`'s 2048 unfound |
| (review 6140d) an object literal's field not a holder | fails: the fixture, `o.most`'s 300 unfound |
| (review 6140d) a name matched by its symbol alone | fails: the fixture, `o.most`'s 300 unfound (read through the literal's type, another symbol) |
| (review 6140d) a destructuring pattern not an assignment | fails: the fixture, `a`'s 16 and `b`'s 24 found |
| (review 6140d) a held literal bounding by any order | fails: the fixture, `code`'s 400 and `o.code`'s 99 found |
| (review 6140d) a default read only in a function | fails: the fixture, the module's `deep = 4096` unfound |
| (review 6140e) a parameter property read in its constructor alone | fails: the fixture, `Fit`'s `max = 64` and `new Fit(undefined, 128)` unfound |
| (review 6140e) an instance field's initializer not read in its class | fails: the fixture, `#o.most`'s 300 unfound |
| (review 6140e) a static's record read in its class at a module's top | fails: the fixture, `Top.R.most`'s 77 found (the audit's) |
| (review 6140e) a local enum's member not held | fails: the fixture, `W.N`'s 128 and `P.Q`'s 96 unfound |
| (review 6140e) a local class's static not held | fails: the fixture, `K.MOST`'s 256 and `K.LEAST`'s 3 unfound |
| (review 6140f, the backward read) imports not followed (no `getAliasedSymbol`) | fails: the fixture, `own`'s 8192 and `print`'s and `say`'s 144 and 136 unfound |
| (review 6140f) an element not read | fails: the fixture, `caps[0]`'s 128 and `this.#caps[0]`'s 160 unfound |
| (review 6140f) a destructured name's source not read | fails: the fixture, `const { most } = o`'s 72 unfound |
| (review 6140f) a shorthand field not followed | fails: the fixture, `pack`'s 55 unfound |
| (review 6140f) nothing the audit's (`audits` false) | fails: the tree test, 89 findings in files no line owes, module constants the audit ties (`contract/src/codemode.ts:54: 512 is held by EXECUTION_NAME_MAX`); the fixture |
| (review 6140f) a record's field never the audit's | fails: the fixture, `Top.R.most`'s 77 found |
| (review 6140f) no declaration assigned again | fails: the fixture, `grown`'s 8 and 4, `a`'s 16 and `b`'s 24 found |
| (review 6140f) no name copying a function's (`copies`) | fails: the fixture, `print`'s and `say`'s 136 and 144 unfound |
| (review 6140f) no caller's argument read (`passed`) | fails: the fixture, 22 findings unfound, first `printable`'s 128 |
| (review 6140f) a figure beside another value counted | fails: the fixture; the tree test, 15 offsets and ratios in files no line owes (`owner/src/erasure.ts:65: 1000 clamps (Math.max)`) |
| (review 6140f) an order with no measure counted | fails: the fixture; the tree test, 21 statuses and codes (`gateway/src/failure.ts:53: 400 is compared with status`) |

| (review 6140g) a field by its index's key not read | fails: the fixture, `o['most']`'s 88 and `o[key]`'s 92 unfound |
| (review 6140g) an index read by its syntax, not its type | fails: the fixture, `o[key]`'s 92 unfound |
| (review 6140g) no heir's member read (`overriding`) | fails: the fixture, `Named`'s 120, `Over`'s 112 and `Deeper`'s 116 unfound |
| (review 6140g) heirs one level deep | fails: the fixture, `new Bigger(62)` unfound (a member's heirs climb through `declaration` too) |
| (review 6140g) no subclass's `new` read | fails: the fixture, `new Big(52)` unfound |
| (review 6140g) no destructured rename a copy | fails: the fixture, `texts('', 8)` unfound |
| (review 6140g) no overload's implementation | fails: the fixture, `over('', 46)` unfound |
| (review 6140g) no `,` or `=` carried | fails: the fixture, `(v.trim(), 54)` and `(x = 58)` unfound |
| (review 6140h) a default export's holder not a name its function is called by | fails: the fixture, `fits('', 132)` unfound |
| (review 6140h) a call by a key indexed under its object | fails: the fixture, `keyedCheck['strings']('', 12)` unfound |
| (review 6140h) a constructor overload's first bodied member of any kind | fails: the fixture, `new Ctor(36)` unfound (`Ctor`'s method comes first) |

Review 6140h's three lines (`fits('', 132)` in `w/src/e.ts`, `keyedCheck['strings']('', 12)`,
`new Ctor(36)`) were written first and failed, each unfound. Neither the default-exported arrow
nor the call by a key occurs in today's Worker or runner source.

Review 6140g's fixture file (`w/src/d.ts`) was written before its build and failed first: nine
findings unfound (`o['most']`, `o[key]`, `Named`'s 120, `Over`'s 112, `new Big(52)`,
`texts('', 8)`, `over('', 46)`, the comma's 54 and the assignment's 58), its owed lines
unfound as they still are. `Deeper` and `Bigger`, at a second depth, came after, and the
mutations above prove them. `r.least`'s 6 replaces `fit.max`, which found nothing of its own.

The rebuild's first fixture lines (`l.name` and `r.most` outside their classes, `new Room(48)`, the destructured `most`, `this.#caps[0]`, `own`) failed first, all eight findings unfound, with `pack`'s 55 and `caps[0]`'s 128, which the old net owed. The lines for a renamed and a `super` call (`print`, `say`, `super(56)`) came with the callers' index that replaced resolving every call, and the mutations above prove them.

## Owed

- [x] ~~`untangle/limits-guard-bounds`: the limits guard reading what it cannot yet, each read or
  decided with its reason: `spelledFigures`' bounds (`limits-literals.md` decision 7: a figure
  in a converted unit, `4 KiB` for 4,096; a figure in JSON; a constant read only in another
  module; an answer's refusal in a field other than `refused`, `why` or `error`), and
  `literalCaps`' (decision 4 here: a literal compared with a name holding no measure it reads,
  a parameter, a `let` or a callback's index; a bound passed through an interface's method or
  bound into SQL's `LIMIT ?`; a pattern's text held in a constant before `new RegExp`; the
  binding-kind check's owed kinds: a value held in a name or field assigned again (an
  accumulator's start: `sandbox/runner/core/frames.ts`' `let bytes = 64`,
  `contract/src/encoded.ts`' `let bytes = 2`), in a field assigned only in the constructor,
  in an object passed to a parameter typed apart from it (an options object's `{ max: 64 }`),
  in an object literal typed as an interface, in an object a destructured parameter takes
  from its callers, in an element or field read at an index of no literal type, wherever it
  sits, changed by a method rather than an assignment (`caps.push`, `Object.assign`), or
  returned by a function or a getter; and an argument of a call through a function value
  (`run(fn)` calling `fn(128)`, an element's or a returned function), whose signature is a
  type, no declaration, or through `.call`, `.apply` or `.bind`), and a
  figure in SQL text a source spells (#6137's `log_capture` triggers in `owner/src/schema.ts`,
  1572864 and 71303168, merged since). With
  them, the caps found so, each named or removed with its row once the net reads its shape:
  the owner's files module's fetch cut tags' 16 (`index < 16`) and a sync writer's named
  agents' 4 (`o.agentsAt(..., 4)`).~~ Done in part (`limits-guard-bounds.md`): read, an
  object typed by a type's field (passed to a parameter typed apart from it, or typed as an
  interface), an object a destructured parameter takes from its callers, an element or field
  at an index of no literal type, an element's function, a function's or a getter's result,
  and a member called by a key of no string-literal type (#6140's final review); decided, an
  accumulator's start, no cap. The rest is owed anew there, on
  `untangle/limits-guard-text` and `untangle/limits-guard-values`.
