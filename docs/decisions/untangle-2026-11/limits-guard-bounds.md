# limits-guard-bounds as built (2026-12-19)

`untangle/limits-guard-bounds`, the open owed line of `limits-literals-guard.md`: the limits
guard (`platform/ci/guards/limits.test.ts`) reading what it could not, each shape read or
decided with its reason, and one shape #6140's final review found that no line named: a member
called by a key of no string-literal type (`check[kind](v, 8)` with
`kind: "strings" | "lines"`, or a string-typed key), which the calls table followed only for a
key of a string-literal type. Owed by the commitments table's `limits` row. Read at main
1b148735d (#6140).

## Research (Fact 14)

What decided the build, each claim about our code read at that commit and each claim about
the compiler probed on TypeScript 6.0.3, the ci workspace's:

- **A key's type says which fields it reads.** `checker.getTypeAtLocation` of an index gives
  a literal type for `"most"`, `0` or a `const` holding one, a union of literal types for
  `kind: "strings" | "lines"` (and for `keyof typeof o`), and `string` or `number` for any
  other. `checker.getResolvedSignature` of `check[kind](v, 8)` gives the first member's
  declaration only (`strings`), never `lines`; of a call through `any`, none. So a call by a
  key cannot be confirmed by its resolved signature: it is confirmed by the fields its key
  admits, each a declaration the checker resolves on the object's type
  (`getPropertyOfType`). Under the platform's `strict` settings a `string` key reads a record
  typed with an index signature (`Record<string, F>`), whose type names no field, so a wider
  key reads what the object's name holds: every element of its list (`caps[i]`) or every
  field of its record.
- **A call's result is its declaration's returns.** `declared` (the call's signature
  resolved to the declaration with a body) already gives each call's function; its `return`
  values, or an arrow's expression body, are what the call is. `measure` reads a call's
  result as a measure (`codePoints(v) > 128`), and reading every return as a bound found four
  numbers in `contract/src/encoded.ts` (`valueBytes`' 4 and 5, the JSON sizes of `null`,
  `true` and `false`, beside `String(value).length` and `escapedBytes(value)`): a function
  returning a measure computes one. Its returns are the call's operands, as an arithmetic
  node's are (decision 4 of `limits-literals-guard.md`): one counts only where every other is
  spelled in figures. A getter (`this.most`, resolved to a `GetAccessorDeclaration`) is read
  the same way.
- **A type's field is given by each object the checker types by it.** A read through a type
  (`o.max` with `o: { max: number }`, `l.name` with `l: L`) resolves to a
  `PropertySignature`, which holds no value. `checker.getContextualType` of an object literal
  gives the type it is written for (a parameter's, a declaration's annotation), and its field
  of the same name (`getPropertyOfType`) has the signature among its declarations exactly
  when the literal's field is given to it: `typed('', { max: 777 })`,
  `const l: L = { name: 190 }`. A destructured parameter's pattern with no annotation
  (`function loose({ least = 2 } = {})`) has an implied type whose field has no declaration,
  and the field its caller's object is typed by is another symbol (probed): there the
  callers' arguments (`passed`) are read instead, each argument's field the pattern names.
- **The tree.** On 1b148735d the net finds 287 literal caps in 77 files. With these reads it
  finds 291 in 77: four more in `owner/src/file-search.ts` (lines 292, 295 and 296, the
  `weight`s 2, 3, 4 and 3 its object literals give a `Field`, each clamped by
  `Math.max(found.get(word) ?? 0, field.weight)`), a file `untangle/limits-literals-rest`
  already owes, so no line changes. No read by a key of no literal type, no call by a key, no
  function's result and no destructured parameter's caller holds a cap anywhere else.
- **What it costs.** Counted per run of `literalCaps` on the tree: the checker resolves 2,221
  calls' signatures, against 1,744 on main (the calls a value reads, through `declared`'s
  cache), and the contextual type of 1,535 object literals' fields (each once, cached; only
  a field whose name a reached type's field has); `fieldOf` runs 698 times against 248. A
  first build read every keyed call's fields again for each parameter (185,000 `fieldOf`
  calls a run), so `fieldsAt` keeps each index's answer. By CPU time on a host loaded 6 to
  13 (4 cores), alternating, `literalCaps`' first run in a process took 7.6 to 7.9 s here
  against 6.5 to 7.2 s on main (one outlier, 13.8 s), and a warm run 3.7 to 4.1 s against
  3.4 to 5.1 s: about a tenth more. The ci project's medium budget is 2.75 times 4,943 ms
  (`ci/budgets.json`).

**Each owed shape, read or decided** (the owed line's own order; "values" and "text" are the
two lines owed below):

| Shape | Here | Why |
|---|---|---|
| a figure in a converted unit (`4 KiB` for 4,096), in JSON, for a constant only another module reads; an answer's refusal in another field | owed: text | `spelledFigures` reads a refusal's text, another mechanism from the net's |
| a literal compared with a name holding no measure (a parameter, a `let`, a callback's index: `owner/src/files.ts`' `index < 16`) | owed: values | what a measure is (a list method's index, a `let` measured), not what a value holds |
| a bound passed through an interface's or a type's method or function-typed field (`o.agentsAt(epoch, 4)`) | owed: values | a function given as a value: its callers are calls through a type's signature |
| a bound into SQL's `LIMIT ?` | owed: text | which `?` a binding fills is the SQL text's |
| a pattern's text held in a constant before `new RegExp` | owed: text | a pattern is text the quantifier rule reads; on 1b148735d every `new RegExp(name)` takes a record's pattern, no constant's |
| a value held in a name or field assigned again by `=`, or only in the constructor | owed: values | each assignment a value; a running value needs telling apart (below) |
| a name changed from its own value (`+=`, `++`, `grown = grown * 2`): an accumulator's start | decided: no cap | its start is one addend of a running value (`frames.ts`' `let bytes = 64`, `encoded.ts`' `let bytes = 2`: a JSON's brackets), the offset decision 1 of `limits-literals-guard.md` calls none; the running value's bound is the measure it is compared with |
| an object passed to a parameter typed apart from it; an object literal typed as an interface | read | `typed`: the contextual type's field |
| an object a destructured parameter takes from its callers | read | each caller's argument's field (`source`); typed, `typed` too |
| an element or field at an index of no literal type | read | `fieldsAt`: each member of a union of literals; a wider key, every element or field the object's name holds |
| a value changed by a method (`caps.push`, `Object.assign`) | owed: values | the method's effect, not a declaration |
| a function's or a getter's result | read | `returns`: the resolved declaration's returns, as operands |
| an argument of a call through a function value (`run(fn)` calling `fn(128)`, an element's, a returned function) or `.call`, `.apply`, `.bind` | owed: values (an element's function is read: `fieldsAt` reads a list's elements and confirms the function each copies) | the callee is a type's signature or the library's method |
| a figure in SQL text (#6137's `log_capture` triggers in `owner/src/schema.ts`) | owed: text | text |
| a member called by a key of no string-literal type (#6140's final review) | read | `fieldsAt`, the same rule as a read by a key |

## What was built

- **`fieldsAt`**: what an index reads, by the keys its type admits. A literal's or each of a
  union of literals': the field it names on the object's type, else the element of the list
  the object's name holds. A wider key's: every element or field of the list or record the
  object's name holds. A read by a key reads each (`value`); a call by a key (`keyed`, every
  call whose callee is an index) calls each function a field or element holds, confirmed
  against the names the function may be called by (`passed`'s `known`), not by the checker's
  resolved signature. The calls index no longer keys a call by its key's string-literal type.
- **`binds`**: each argument `passed` reads, by the parameter it binds first. A finding
  names that parameter's function (`binds lines's bound least`); it named the checker's
  resolution before, a second resolution beside `passed`'s, which for a union key names the
  first member and for a wider key none.
- **`returns`**: a call `value` reads (`declared`), or a getter `declaration` reaches, is read
  as its declaration's returns, each counted only where every other is spelled in figures.
  A literal so found is described `is returned by limit, a bound`.
- **`typed`**: a type's field, a class's field or a parameter property that a read reaches
  is given each object literal's field whose contextual type's field is it, each literal's
  contextual field resolved once (`contextual`) and each declaration read once a way
  (`typings`). **`source`** reads a destructured parameter's field from each caller's
  argument, where it returned for any parameter's pattern before.
- The guard's header, `literalCaps`' comment and the fixture test's name say the same; the
  tables of `limits-literals-guard.md` are corrected where a row said owed for what is read.
  The commitments table's `limits` row names the two lines owed below.

## Decisions

1. **The split.** The line's shapes need five reads. Three the checker gives the net as it
   stands: what a key's type admits, what a call's declaration returns, and what a type's
   field is given, each a few lines in `value`, `declaration` and `source`; they land here.
   Two need more, and are owed anew on a line each, so each lands as one reviewable PR:
   `untangle/limits-guard-text` (the figures and bounds a text spells: `spelledFigures`'
   bounds, SQL's figures and `LIMIT ?`, a pattern held in a constant) and
   `untangle/limits-guard-values` (a function given as a value and a value given after its
   declaration: function values, a type's methods, `.call`/`.apply`/`.bind`, a later `=`, a
   method's change, and what a measure is).
   Each line names the cap it owes once its read is built: `files.ts`' 16 on values,
   `agentsAt`'s 4 on both (a function-typed field into `LIMIT ?`).
2. **One rule for a read and a call by a key** (`fieldsAt`). Followed before only for a key
   of a string-literal type, by the call's resolved signature; read now by every key the
   type admits, so `check[kind]` reaches `lines` as well as `strings`, a wider key every field
   of the record it holds. An element's function (`[printable][i](v, 8)`) is confirmed the
   same way, by the function the element names.
3. **A call's returns are operands.** Read alone, every literal a measure-computing function
   returns would be a cap (`valueBytes`' 4). The rule a literal beside another value is an
   offset (`figured`) already says when a literal is the value; a call's returns combine the
   same way, so no new rule.
4. **An accumulator's start is no cap** (decided, not owed). A name a compound assignment or
   a `=` of itself changes holds a running value; its start is one addend of it, the offset
   decision 1 of `limits-literals-guard.md` names, and the bound is what the running value is
   compared with (`EVENTS_BODY_MAX` in `frames.ts`). A plain later `=` (`max = 128`) is owed
   on values with the constructor's assignment: each is a value the name holds, which reading
   needs the accumulator told apart.

## Untangle check

- Found: a call by a key was indexed under its key's string-literal type and confirmed by the
  checker's resolved signature, so a union key reached its first member only and a wider key
  nothing, neither followed nor owed (#6140's final review). Fixed: `fieldsAt`, the one rule a
  read by a key already needed, confirms each field its key admits.
- Found: `describe` named a call's bound by resolving the call again, a second answer beside
  `passed`'s, wrong for a union key and a crash for a wider one. Fixed: `binds`, the parameter
  `passed` read.
- Found: `source` returned for any parameter's pattern, a special case owed in a comment.
  Fixed: the callers' arguments, which `passed` already reads.
- Found: `value` treated an index of a literal type apart from every other index. Fixed: one
  path (`fieldsAt`), a literal key the one-member case.
- Left, each owed below with its reason: the shapes on the two new lines.
- Retro-check (Fact 17): the 13 open PRs changing Worker or runner source at 1b148735d
  (#6149, #6148, #6145, #6143, #6117, #6112, #6110, #6109, #6108, #6107, #6106, #6105,
  #6034), main's net and this one each run on the PR's tree: every one finds the same four
  more, `file-search.ts`' weights (287 to 291; #6034, on an older base, 331 to 335), so no
  open PR adds a cap these reads find. Built work the reads change is the tree above.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Mutations

The tests failed first: the fixture's five lines by a key (`d.ts` lines 24, 31 to 34) before
`fieldsAt`, 88 of the 93 then expected, each unfound. The lines for results and typed objects
(`d.ts` 25, 26, 35 to 37 and `c.ts` 19, the first three left owed and unfound by #6140), for
an element's function (`d.ts` 38, unfound on main, whose calls index keyed no call by a key of
no literal type) and for objects typed as a class (`d.ts` 39) came with their reads, which the
mutations below prove. Each mutation was run once on the built tree, and restored after:

| Mutation | Result |
|---|---|
| a call by a key confirmed by its resolved signature, as before | fails: the fixture, `unionKey`'s 14 (`lines`) and `wideKey`'s 16 unfound |
| a wider key admits nothing | fails: the fixture, `caps[i]`'s 170, `wideKey`'s 16 and `wideRead`'s 198 unfound |
| a union of literals read as a wider key | fails: the fixture, `unionRead`'s `other: 222`, a field its key does not admit, found |
| no call's returns read | fails: the fixture, `limit`'s 202 and 206 unfound |
| every return counted, figures or not | fails: the tree test, `contract/src/encoded.ts:92: 4 is returned by valueBytes, a bound` and three more; the fixture, `measured`'s 210 found |
| no getter read | fails: the fixture, `Got`'s 180 unfound |
| no `typed` | fails: the fixture, `typed`'s 777 and `typedL`'s 190 unfound |
| `typed` for a type's field only, no class's field or parameter property | fails: the fixture, `const b: Base = { most: 234 }` and `const r: Room = { most: 238, least: 7 }` unfound |
| no caller's argument's field for a destructured parameter | fails: the fixture, `loose({ least: 218 })` unfound |
| a call's bound named by its resolved signature, as before | fails: the fixture, a `TypeError` on `wideKey`'s call, which resolves to none |
| an element's function taken as the element, not the function it names | fails: the fixture, `fits[i]!(v, 226, 'x')` unfound |

## Owed

- [ ] `untangle/limits-guard-text`: the limits guard reading what a text spells, each read or
  decided with its reason: `spelledFigures`' bounds (`limits-literals.md` decision 7: a figure
  in a converted unit, `4 KiB` for 4,096; a figure in JSON; a constant read only in another
  module; an answer's refusal in a field other than `refused`, `why` or `error`); a figure in
  SQL text a source spells (#6137's `log_capture` triggers in `owner/src/schema.ts`, 1572864
  and 71303168); a bound bound into SQL's `LIMIT ?`; and a pattern's text held in a constant
  before `new RegExp`. With them, the caps found so, each named or removed with its row once
  the guard reads its shape.
- [ ] `untangle/limits-guard-values`: the limits guard's net reading a value given after its
  declaration or through a function value, each read or decided with its reason: a literal
  compared with a name holding no measure it reads (a parameter, a `let`, a callback's index);
  an argument of a call through a function value (`run(fn)` calling `fn(128)`, a returned
  function, an interface's or a type's method or function-typed field: `o.agentsAt(epoch, 4)`),
  or through `.call`, `.apply` or `.bind`, or a tagged template; a value a name or field holds
  from a later plain `=` or only from its constructor; a value changed by a method rather than
  an assignment (`caps.push`, `Object.assign`); and a record or list a parameter takes from
  its callers, read at a key. With them, the caps found so, each named or removed with its row
  once the net reads its shape: the owner's files module's fetch cut tags' 16 (`index < 16`)
  and a sync writer's named agents' 4 (`o.agentsAt(..., 4)`, which `untangle/limits-guard-text`'s
  `LIMIT ?` read reaches too).

## Sources

- TypeScript 6.0.3's compiler API, the ci workspace's, probed 2026-12-19:
  `getResolvedSignature` of a call by a union key (its first member's declaration), of one
  through `any` (none); `getTypeAtLocation` of a key (literal, union, `string`, `number`);
  `getContextualType` of an object literal and `getPropertyOfType`'s declarations (the
  signature for a typed parameter; none for an untyped pattern's implied type).
- `limits-literals-guard.md` (its research, decisions 1 and 4, the reads, calls and binding
  tables) and `limits-literals.md` (decision 7), read at 1b148735d.
