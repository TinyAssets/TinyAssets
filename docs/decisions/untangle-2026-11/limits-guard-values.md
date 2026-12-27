# limits-guard-values as built (2026-12-20)

`untangle/limits-guard-values`, an open owed line of `limits-guard-bounds.md`: the limits
guard's net (`platform/ci/guards/limits.test.ts`) reading a value given after its declaration
or through a function value, each shape read or decided with its reason, and the caps found so
named or removed with their rows. `untangle/limits-guard-step` rides this branch, at the
coordinator's call of 2026-12-20: the net reading a compound assignment's figure (a loop's
step, `first += 2`), owed by `limits-literals-sandbox.md` (#6169), is a value given after a
declaration too, the same read. Owed by the commitments table's `limits` row. Read at main
d7f5de1df; review 6185's findings fixed on main f1716a86a's merge.

## Research (Fact 14)

What decided the build, each claim about our code read at that commit and each claim about
the compiler probed on TypeScript 6.0.3, the ci workspace's:

- **A call through a function value resolves to a type, no body.** `getResolvedSignature` of
  `fn(128)` with `fn` a parameter, of `o.agentsAt(epoch, 4)` with `agentsAt` a function-typed
  field of `SyncIgnoreTold`, and of `f.fits(v, 8)` with `f` an interface, gives the type's
  signature, whose declaration has no body, so `declared` finds no function and `passed` no
  caller. Of the tree's calls, 10,041 resolve to a declaration with a body, 6,803 to the
  library's, 3,895 to none, and 1,367 to a type's signature (822 a method signature, 168 a
  function-typed parameter, 138 a function-typed field, 133 a type alias, 83 a class's
  function-typed field, 23 others). Those passing a figure of 2 or more: `sources/src/check.ts`'
  19 calls of `argv(..., 16)` through `type Argv` (an argv's most entries), `owner/src/files.ts`'
  `o.agentsAt(Number(epoch), 4)`, and ports, codes and units (`io.plain(door, 80, ANSWER_MS)`,
  `socket.close(1000)`, `now * 1000`). No `.call`, `.apply`, `.bind` or tagged template passes a
  figure in the tree. So a call through a value is found from the function: each place its
  value is handed on to (a parameter, a holder, a member, a return, `.bind`), and each call
  through that place. `checker.getContextualType` of an object literal gives the type it is
  written for, whose member of the field's name (`getPropertyOfType`) is the declaration a call
  through the type resolves to; `getContextualSignature` is not public, and
  `getContextualType(fn).getCallSignatures()[0]` gives a callback's parameters as the library
  declares them.
- **A name beside a figure.** The orders and clamps whose figure (decimal, 2 or more) sits
  beside a name holding no measure as main reads one: 48 parameters (character codes in
  `contract/src/sync-ignore.ts` and `encoded.ts`, HTTP statuses), 14 `let`s, 11 `for`
  counters (`c < 256`, `attempt < 3`, `batch < 64`, a tar header's offsets 512, 148 and 156),
  3 destructured names, and callbacks' parameters (`s >= 400`, an `every`'s value; `index < 16`,
  a `filter`'s index in `owner/src/files.ts`). A counter is given only figures and its own
  steps: a position, which decision 1 of `limits-literals-guard.md` already calls no measure. A
  `let` given a measure holds one (`let room = PAGE_BYTES - jsonBytes(...)`), a parameter
  whose default or caller's argument is one does, and a list method's index counts the
  elements before it: `filter((_, index) => index < 16)` keeps 16 as `slice(0, 16)` does.
- **A later `=` is an alternative.** A name a later plain `=` (or a constructor's
  `this.#max = 999`) gives a value holds each value given, one at a time, as a function's
  returns are (`limits-guard-bounds.md` decision 3): each counted unless another is a measure.
  A compound assignment, `++` or a `=` reading the name itself makes a running value, whose
  start is no cap (that log's decision 4).
- **A method's change.** The library adds to a list by `push`, `unshift` (each argument) and
  `splice` (from its third), and `Object.assign(target, ...sources)` copies each source's
  fields; each is a member of the list or record its target names.
- **A step.** On the tree, the steps a bounding running value takes by a figure: the sync's
  `first += 2` (`sandbox/runner/core/sync.ts`, owed by `untangle/limits-literals-sandbox`), the
  placed body's `at += 2` (`owner/src/bodies.ts`, two chunks a `FILES` call: a copy of
  `BATCH_BYTES / CHUNK_BYTES`), UTF-8's widths in `contract/src/text.ts`' `utf8Bytes` and
  `encoded.ts`' `fitted` and `unitBytes` (2, 3 and 4 bytes, copies of each other), and a
  pair's or an escape's
  second unit (`i += pair ? 2 : 1`, `j += p[j + 1] === 92 ? 2 : 1`).
- **One solver for every search** (review 6185d). The standard shape of a search over a
  program that may reach itself is a worklist fixpoint over a dependency graph: monotone
  equations, each answer only growing in a finite lattice, solved by chaotic iteration
  (Kildall 1973; Cousot and Cousot 1977) with a work list that puts back only the equations
  reading an answer that grew (Nielson, Nielson and Hankin, *Principles of Program Analysis*,
  2.4 and 6.1). Its cost is the answers' heights times the reads between them, whatever the
  order. Taken from it: the work list, the read edges, put back on growth, and the bound.
  From salsa (rust-analyzer's query engine): queries asked on demand, each keyed and
  memoised, and a cycle iterated from each query's initial answer to its fixpoint
  (`cycle_initial`), never by recursion. From stratified Datalog: a rule that negates another
  relation (a value counted only where no other is a measure) runs in a higher stratum, once
  the lower is solved.

**Each owed shape, read or decided** (the owed lines' order):

| Shape | Here | Why |
|---|---|---|
| a literal compared with, or clamped beside, a parameter holding no measure as main read one | read | `measured`: a parameter whose default or caller's argument is a measure (`over('x'.length)`), so an order and a clamp read it alike |
| beside a `let` | read | `measured`: a `let` any value given to which is a measure (`room`, `bytes += p.length`) |
| beside a callback's index (`owner/src/files.ts`' `index < 16`) | read | `INDEXES`: a parameter the library names `index` or `currentIndex` at the callback's place in the call's resolved signature (`calledBack`), the callback written in place or handed by name (`tags.filter(firstTags)`) |
| beside a counter (`i < 306`, `attempt < 3`) | decided: no cap | a position, given figures and its own steps (`limits-literals-guard.md` decision 1) |
| an argument of a call through a parameter's function (`run(fn)` calling `fn(128)`) | read | `callers`: each call through the parameter its value is passed to |
| through a returned function (`maker()('', 8)`, `const made = maker()`) | read | `callers`: each call of the function that returns it, and its holders, each holder and place once in its own work list; the returning function's callers asked of the solver, so a function returning its own call (`make(n - 1)`) or another's that returns it ends (reviews 6185c and 6185d) |
| through an interface's or a type's method or function-typed field (`o.agentsAt(epoch, 4)`) | read | `givenAs`: the member an object literal's field or a class's member is given as |
| through `.call`, `.apply`, `.bind` | read | `.call`'s arguments after the first, `.apply`'s list literal, `.bind`'s bound first: a holder, a place and a call keep every list of bound arguments they are reached with, each cut at the parameters an argument binds (an explicit `this` none), and a call the checker resolves to the function binds the empty list too, beside each list its holder is known with, so a function reached bound and unbound (`run(cut.bind(null, 3))`, `run(maker())`) binds each way, whichever is reached first, and one bound again and again (`g = g.bind(null, 1)`) ends (reviews 6185e and 6185f). A call typed as the function (`t.cut(514)` through `Tools.cut: typeof cut`, given `bound()`) is read as unbound too, since its type admits the function itself, though only the bound value reaches it here: an over-approximation, so an argument may be found binding a parameter it does not (`from`, were `from` the bound) (review 6185g). That may add a finding, or, where the argument is a measure, hide a figure that is an alternative to the parameter (`declaration`, `returns`): `cut = (n, max = 0) => { let lim = 500; if (max > 0) { lim = n; } return 'a long text'.length > lim; }` reached through `Tools.cut` as `t.cut(v.length)` and through `bound()`'s `cut.bind(null, 3)` reads `n` as holding `v.length`, so 500 is missed; `t.cut(5)` finds it (review 6185h, probed at fbd5958b4) |
| through a tagged template | read | the tag's arguments after its strings, each template span |
| through a chosen branch (`apply(w ? big : small)`) or a record's member read by a key | read | `chosen`, and `keyedAt`: the key's reads (`fieldsAt`) |
| a value a later plain `=` gives a name, a parameter or a field, or only its constructor | read | `given`: each value an alternative, counted unless another is a measure; a parameter's beside its default and its callers' arguments, in its read, its measure and the records it holds (`if (max === undefined) { max = 500; }`, review 6185d) |
| a shorthand's value in a destructuring `=` (`({ lo, hi } = { lo, hi: 500 })`) | read | `assignment`: a shorthand's value resolved as `holding` resolves a name, so `lo` given itself is running, its start no cap, and `hi`'s 500 an alternative (review 6185d) |
| an element's `=` (`slots[0] = 344`) | read | `given`'s members: the list its name holds |
| a value a method changes (`caps.push`, `Object.assign`) | read | `changes`: `ADDS`' methods and `Object.assign`'s fields |
| a record or list a parameter takes from its callers, read at a key | read | `recordsOf`: its default and each caller's argument, names followed |
| a search that meets itself (`check`'s callers resting on its record's key, `kinds[kind]`; a record passed on through a recursive call; functions calling each other) | read | `Solver`: each search a query of one work-list solver, its answer only growing, read again only when one it read grows, to the least fixpoint whichever is asked first (reviews 6185d to 6185f, in place of reviews 6185b's and 6185c's `settled`); `recordsOf` among them, no depth |
| a running value's step (`first += 2`, `left = left - 8`) | read | `given`'s steps: read where the running value is read as a bound, whatever declares it: a `let`, a running parameter (`at = 0`), a binding element (`let { at } = o`) |
| a running value's start | decided: no cap | `limits-guard-bounds.md` decision 4, unchanged |

## What was built

- **`callers`**: each call of a function with the arguments it binds its parameters to, found
  through every holder its value may be called by: its own names and copies (`passed`'s rule,
  moved here), a parameter it is passed to, a member it is given as (`givenAs`), a name or a
  field `=` gives it, a list's element or a record's field read by a key, each call of a
  function returning it, `.call`, `.apply`, `.bind` (its bound arguments first) and a tagged
  template. A call by a holder's name is kept where the checker resolves it to the function or
  its callee names a holder. `passed` now maps `callers`' calls to a parameter's argument, and
  each call is indexed with no argument too, whose result a function may be. An index of
  references whose value is handed on (`handed`) keeps the search to them.
- **`measured`**: what a name holding a measure is: a `let` any value given to which is one; a
  parameter whose default or caller's argument is one; a list method's callback index, by the
  library's name for the parameter at the callback's place in each library call `callers`
  finds the function handed to (`calledBack`), so a callback handed by name is read as one
  written in place. A parameter is a measure by a later `=`'s value too (review 6185d).
- **`Solver`** (reviews 6185d and 6185e, in place of reviews 6185b's and 6185c's `settled`,
  its held partial answers, each search's own seen-set and `STEPS_PER_NODE`): the one solver
  of every search that may reach itself, directly or through another, the net's and
  `Modules`'. Each search is a kind of query keyed by a node or a name (decision 8's table),
  whose answer is a set that only gains members: a list's elements, a measure once true, a
  value or a text once found, each member a syntax node, a name, a figure or a flat tuple of
  them, so drawn from the source and finite (a member of any other kind fails, naming the
  query). A body never calls another: it asks, which gives the asked query's answer so far
  and records that the asker read it, a query never asked going on the work list; when an
  answer gains a member, each query that read it goes back on the list, and the solver runs
  until the list is empty. Growth is told by the members, never by a count: an answer that
  loses a member fails, naming the kind and the file and line of the query, so a body that
  is not monotone (review 6185e's `callers`, which kept the first `.bind` list a holder was
  reached with, and review 6185f's, which bound a call the checker resolves to the function
  with the empty list only while its holder was unknown) fails loudly rather than finding by
  the order it ran in. Every body was read for another member replaced rather than added
  (review 6185f): each kind's answer is a union of the answers it reads, `measured` turns
  true by a `some`, `spelled` and `Modules`' `origin` and `value` are unknown until found
  and found once, and the reads negate `measured` only from the stratum above; `callers`'
  fallback was the one. The reads (`value`,
  `declaration`, `returns`) count a value only where no other is a measure, a negation of
  `measured`, so they are a higher stratum and ask the searches only once those are solved.
  So no body runs inside another of its stratum: the stack holds one body a stratum, never a
  path; each search ends, its answers finite and only gaining; nothing restarts from none;
  the fixpoint is the same whichever query is asked first, so the order test reads its
  files in both orders, each in its own net, and two cases whose first query matters have a
  bounding place in each file, so each file's read asks its own search first: review
  6185e's (`callers(cut)` or the returning `maker`'s, 388) and review 6185f's (`callers(cut)`
  or the binding `bound`'s, 389). Each mutation those reviews found fails the order test,
  and in a way that differs with the order (review 6185g): keeping the first list throws a
  lost member when `k.ts` is read first and misses 388 silently when `l.ts` is; the empty
  list kept only while a holder is unknown throws when `k.ts` is read first and passes when
  `l.ts` is. The work list is taken from its end; and the bodies run at most
  Q + Σ growths(q) × readers(q) times (Q queries, each run once and again each time one it
  read gains): the answers' heights times the reads between them, not paths or rounds. No
  ceiling of runs is kept (review 6185e: a ceiling of 8 a query failed the 40-table chain,
  a correct read): a loss fails and a gain is finite. Counted on a copy of the guard: the
  tree's read ran 16,866 bodies for 15,014 queries (1.12 a query, under its bound of 28,796);
  the walk test's shapes 1.54 to 3.03 a query (the 40-table chain 1,034 runs for 341
  queries, under 2,751); the fixtures at most 2.0.
- **No search inside another, checked** (reviews 6185d and 6185e): the test "reaches every
  search of the net only through the solver" reads `limits.test.ts` with the checker. Its
  nodes are the named functions of `literalCaps`, `Modules` and `Solver`: a declaration, a
  method or an accessor, or a function a variable, a field, an object's field or an `=`
  holds. A reference to one, from inside another, is an edge from the innermost named
  function it sits in; a body a `kind` registers is never a node, so a reference inside it
  is its enclosing function's (`literalCaps`'), and an ask names a kind's asker, no function.
  No node may reach itself through the edges, but a syntax tree's walk (`ts.forEachChild`
  handed the function itself); and each body a `kind` registers is written where it is
  registered, so no other function holds it and only the solver runs it. A search written
  as a recursion fails it in each form: a named function (`deep:1575`), an `=`'s
  (`again:1268`), an object's field (`walk:1267`), an accessor (`depth:249`).
- **A finding names the first parameter in the source** an argument binds (its file's
  path, then its place) among the parameters the read has asked of it, not the first read
  (review 6185c: `fits`' `max` in `k.ts`, not `most` in `l.ts` read first). The caps never
  depend on the order of the reads; a finding's text can, where a read asks only one of two
  parameters an argument binds (review 6185f's `last = max + q` beside `g(q)`), and the tree
  is always read in path order. Naming it from every parameter would ask the callers of
  every function, so the claim is the caps' (review 6185f).
- **`given`**, in place of `assigned`: what code gives a declaration after it, found once: each
  later `=`'s value (a constructor's too, an assignment pattern's at its place), each element
  an element's `=` gives the list, each step, and whether it is running. `heldBy` reads the
  values as alternatives; `holds` ends at a running value as before.
- **`changes`** and **`recordsOf`**: a list's or a record's members from `push`, `unshift`,
  `splice`, `Object.assign` and element `=`s, and the records a parameter takes from its
  callers, which `fieldsAt` reads at a key; a property read reads a changed record's field.
- **The step**: `STEPS` (`+=`, `-=`, and a `=` adding to or taking from the name itself); a
  running declaration's steps are read wherever the net reads the declaration as a bound,
  whatever declares it (a parameter's and a binding element's too, review 6185), and a finding
  says `steps first, a bound`.
- **Findings** say `is added to caps`, `is held by lim` (a later `=`), `steps first`, and a
  record passed to a parameter `binds firstOf's bound caps`.
- **The caps the step found**, named or removed: `contract/src/text.ts`' `UTF8_BYTES` (a
  character's UTF-8 width past ASCII, 2, 3 or 4 bytes), read by `utf8Bytes`, by its window's
  size (`3 * text.length` before) and by `encoded.ts`' `fitted` and `unitBytes`, which held
  their own copies (`unitBytes`' JSON escapes, 2 and 6 bytes, stay: an escape's width);
  listed in `limits-audit.md`'s "Not caps" as protocol (a format's). A pair's second unit and an
  escaped slash's are stepped one at a time (`i++` again), as `escapedBytes` steps a pair: no
  figure. `owner/src/bodies.ts`' send steps `BATCH_BYTES / CHUNK_BYTES` chunks a call, the
  figure its 2 copied.
- The guard's header, `literalCaps`' comment and the fixture test's name say the same; the
  reads, calls and binding tables of `limits-literals-guard.md` are corrected where a row said
  owed for what is read. The commitments table's `limits` row drops this line.
- **The tree read in parts** (review 6185): `literalCaps` gives a read, each call reading the
  places in the files it is handed that no call read yet, in path order, and giving every cap
  the places read so far bound; each file's number literals and patterns are walked once
  (`marks`), with each text, so a read keeps those the caps hold and the figures a query
  read in a text (`queried`, #6183's). The tree test reads a workspace a test, in
  path order, its stale excuses left to the last test, which reads the net whole: the same
  read as one call, in the same order, its program, index and caches built once by the first
  test that reads it.
- Time: CI's run of #6185 at 03e206734 took the tree test 8,812 ms on a runner of calibration
  17.56 ms, about 10.7 s on the budget's runner (21.37 ms), against a medium budget of 2.75
  times the ci guards' slowest, 4,943 ms: about 13.6 s, so 79% of it; main at c36570726 took
  10,017 ms at 22.47 ms, about 9.5 s, 70%. Profiled on this host (Node, `--cpu-prof`), the read
  is the checker's: `callers`' resolutions a third, `typed` a sixth, the program and the index
  a fifth together; no read is a hotspot to index away (the contract's places, read first,
  warm the checker for the rest). Read in parts, the slowest test on this host under load
  (11 on 4 CPUs) is the first workspace's, which builds the program and the index: 3.8 s; the
  contract's 3.2 s, the owner's 2.0 s, the rest under 1 s, the whole 0.4 s, each under a third
  of the 17 s the medium class gives on this host. `ours` is cached per file, `changes` indexes
  the changing calls by their target's name once, and `measured` reads each declaration once
  where no cycle is open. With `settled` (review 6185b), at 864acfce9's merge on this host
  (calibration 26.9 ms, load 1.5 to 3.5): the first workspace's test 2.8 to 3.2 s, the
  contract's 2.4 to 2.5 s, the owner's 1.8 to 1.9 s, the rest under 0.3 s, the whole 0.05 s,
  each under a third of the 17.2 s the medium class gives here; the first is about 2.5 s on
  the budget's runner, 19% of its 13.6 s. With review 6185c's walks, each ending by its own
  rule, at 864acfce9's merge on this host (calibration 25.0 to 26.3 ms, load 0.9): the first
  workspace's test 2.7 to 2.8 s, the contract's 1.6 to 1.7 s, the owner's 1.6 to 1.7 s, the
  rest under 0.3 s, the whole 0.04 s, against a third (5.4 s) of the 16.3 s the medium class
  gives here; the first is about 2.3 s on the budget's runner, 17% of its 13.6 s. With the
  solver (review 6185d), at 864acfce9's merge on this host (calibration 25.1 to 29.6 ms, load
  3.3 to 4.4): the first workspace's test (codemode's) 2.7 to 3.3 s, the contract's 1.7 to
  2.1 s, the owner's 1.7 to 1.8 s, the rest under 0.3 s, the whole under 0.15 s; the first is
  about 2.0 to 2.4 s on the budget's runner, 15 to 17% of its 13.6 s. The text test, whose
  `Modules.value` and `delegates` are the solver's now, 2.8 to 3.2 s, against main's 2.95 s
  and be2f9e050's 2.9 s on the same host. With every list of bound arguments kept and growth
  told by members (review 6185e), on this host under other sessions' load (7.6 to 9.5,
  calibration 25.0 to 26.1 ms), each run beside 6e300c14f's: the first workspace's test 2.8
  to 3.1 s against 3.1, the contract's 1.8 to 2.1 s against 2.2 to 2.5, the owner's 1.6 s
  against 1.8, the text test 2.7 to 3.3 s against 3.2 to 3.5; the first is about 2.3 to 2.6 s
  on the budget's runner, 17 to 19% of its 13.6 s. With review 6185f's `callers` and no
  `Order`, beside 2385753be's under the same load (5.1 to 6.1, calibration 26.1 to 29.1
  ms): the first workspace's test 2.8 to 3.1 s against 3.1 to 3.2, the contract's 2.0 to
  2.2 s against 2.3, the owner's 1.9 s against 1.8 to 1.9; the same 94 caps.

## Caps found

On the tree at main 2118e6d84's merge (#6183, `untangle/limits-guard-text`, merged), the net
finds 233 literal caps in 49 files against main's net's 209: 24 more (at d7f5de1df, before
#6183's `LIMIT ?` read, 233 against 210, agentsAt's 4 unreached), each in a file an open owed
line already owes, so the tree test passes them by that line and the PR naming them lands
its names:

| Where | Found | Named by |
|---|---|---|
| `owner/src/files.ts` 3823 | `index < 16`, the fetch's tags | `untangle/limits-literals-owner` (#6173, `FRONT_SHOWN.tags`) |
| `owner/src/files.ts` 3815, 3826 | `room < 8`, a `let` given a measure | `untangle/limits-literals-owner` (#6173) |
| `owner/src/files.ts` 3710 | `o.agentsAt(Number(epoch), 4)`, binding `agentsAt`'s `most` | `untangle/limits-literals-owner` (#6173, `AGENTS_SHOWN + 1`) |
| `sources/src/check.ts`, 19 lines | `argv(..., 16)` and its 8s, 4s and 2 through `type Argv` | `untangle/limits-literals-rest` (#6171) |
| `sandbox/runner/core/sync.ts` 732 | `first += 2` | `untangle/limits-literals-sandbox` (#6169, `GET_READS`) |

`owner/src/files.ts`' `o.agentsAt(Number(epoch), 4)`: the net follows the call through
`SyncIgnoreTold`'s field to `owner/src/owner-do.ts`' arrow and on to `runs.ts`' `agentsAt`,
whose `most` binds SQL's `LIMIT ?`: the text a bound fills, `untangle/limits-guard-text`'s
read. With both reads, on main since #6183 merged, the 4 is found (`binds agentsAt's bound
most`); #6173 names it (`AGENTS_SHOWN + 1`).

At main 864acfce9's merge (#6169 and #6171 merged), the net finds 94 caps in 32 files against
main's net's 90 in the same files: the four in `owner/src/files.ts` above, which
`untangle/limits-literals-owner` (#6173) still owes. `sources/src/check.ts`' are named
(#6171), and the sync's step is `first += GET_READS` (#6169): neither is owed now. With the
solver (review 6185d), the same 94 caps, line for line; and with review 6185e's
`callers`, the same 94 in either order of the work list.

## Decisions

1. **A function value is found from the function** (`callers`). The checker resolves a call
   through a value to a type's signature, so the call cannot name its function; the function's
   value can be followed to every call through it. One search serves every holder: a parameter,
   a member, a name, a return, `.bind`, a list's or a record's slot read by a key. A function
   met again within its own search is a query asked again: it reads the calls found so far,
   and is read again when they grow (decision 6).
2. **What a measure is, not what a figure is** (`measured`). A counter is a position and no
   measure (decision 1 of `limits-literals-guard.md`), so `i < 306` stays none; a `let` or a
   parameter is a measure by the values it is given, as a `const` was by its initializer. A
   callback's index is told by the library's own parameter name at the callback's place in
   the call's resolved signature, never by ours: a list of the library's names (`INDEXES`),
   not of our call sites. The resolved signature, not the callback's contextual type, so a
   callback handed by name (`tags.filter(firstTags)`, a `function` declaration) reads as one
   written in place (review 6185).
3. **A name's values are alternatives** (`heldBy`), as a function's returns are: one rule for
   a later `=` and a `return`, so `let lim = 336; if (w) { lim = v.length; }` is none, beside a
   measure, and `let lim = 332; if (w) { lim = 334; }` gives two caps.
4. **A step bounds where its running value does** (`untangle/limits-guard-step`, riding this
   branch). Its start stays no cap. A step's figure is no cap by its meaning where it is a
   format's width, which no shape tells from a page's: named once and listed in the audit
   (`UTF8_BYTES`, protocol), or written as the advance it is (a pair's second unit stepped as
   the first is), the audit's route for a number that bounds nothing. `bodies.ts`' 2 was a
   page, `BATCH_BYTES` worth of chunks, and is that division now.
5. **The methods are the library's adds and `Object.assign`**. A `Map`'s `set` is no record
   read by a key: its `get` is a call, a measure, so no figure beside it is read.
6. **A search through a cycle is a least fixpoint, solved by one work list** (reviews 6185,
   6185b, 6185c and 6185d). A kept guess made findings depend on the order of the reads
   (`f2`'s and `g2`'s 368 unfound when `f2` was read first; `check`'s 370 unfound when
   `v.length > most` was read before the record's function): a guard must never miss
   silently (Fact 8). Reviews 6185b and 6185c answered with a memo (`settled`) holding partial
   answers beside the search they rested on, and with each walk's own seen-set or depth. Five
   reviews then found the same shape in turn, a recursion ending or costing by its own
   hand-written rule (the read order, a work list with no seen-check, a depth, a cycle read
   again from none, `declaration` recursing on itself), so the core is the standard one
   (research): one worklist solver (`Solver`). No answer is partial: each is the solver's
   answer so far and gains until the list is empty, so a cycle costs its answers' growth
   times its reads, whatever the order or the paths, and nothing is held or dropped. That
   holds only if every body is monotone: review 6185e found `callers` keeping the first
   `.bind` list a holder was reached with, and review 6185f its call resolved to the function
   bound with the empty list only while the holder was unknown, so its answer changed with
   the order. Every list is kept now, each cut at the parameters an argument binds, the empty
   list beside a holder's, and an answer that loses a member fails, so a body that is not
   monotone cannot pass silently.
7. **The tree read in parts, not a lighter net** (review 6185, the skill's time rule). The
   profile has no read to index once as `handed` is: the cost is the checker's type work,
   spread over the places. A workspace a test splits it with the read unchanged; a net per
   Worker would not be the same net (a callers' read from one Worker reaches a caller in
   another), so it is one net read in parts. A test reads its own part, so `-t` on any one
   still passes or fails on its own; only the whole test judges a stale excuse.
8. **One solver, every search a query of it** (review 6185d, in place of review 6185c's
   walks each ending by its own rule). A depth ends a cycle by giving up, so past it a cap is
   silently missed (`recordsOf`' 8); a seen-set ends a walk by a rule each search writes for
   itself, and a search recursing through another costs by paths (ten functions calling each
   other). A search that reaches others only through the solver ends because its answers are
   finite and only gain, and costs within the bound above; the guard test keeps a new search
   from calling another. The kinds:

   | Kind | Stratum | Key | Answer, a set that only gains |
   |---|---|---|---|
   | `fieldsAt` | search | a read by a key | the fields and elements it reads |
   | `heirs` | search | a class or an interface | each class and interface extending it, through each other |
   | `recordsOf` | search | a declaration | the records and lists it may hold: its initializer, a parameter's default, callers' arguments and later values, names followed |
   | `changes` | search | a record or a list | the members a method or an element's `=` gives it |
   | `callers` | search | a function | its calls, each with every list of arguments it binds (`.bind`'s first), cut at the function's parameters, and the library's calls it is handed to (`calledBack`) |
   | `passed` | search | a parameter | the arguments its callers bind it to, from every list |
   | `measured` | search | a declaration | whether it holds a measure: true once a value it holds is one |
   | `spelled` | search | a text | its parts, unknown until each text it holds is known |
   | `value`, `value (counted)` | read | an expression | the caps its value is |
   | `declaration`, `declaration (counted)` | read | a declaration | the caps its values are |
   | `returns`, `returns (counted)` | read | a function | the caps its returns are |
   | `Modules`' `origin` | its own solver | a module and a name | the declaration its import chain ends at; a cycle's, none |
   | `Modules`' `value` | its own solver | an expression | a constant's figure, unknown until found; a cycle's, none |
   | `Modules`' `delegates` | its own solver | a module | the names it delegates, its imports' and its own growing together |

   Inside a body, a walk over its own nodes keeps its own seen-set, finite, and asks the
   solver for every search: `callers`' holders (`known`), places (`placed`) and calls
   (`found`), each by its node and each list of bound arguments, `returns`' local constants
   (`followed`). A syntax tree's walk (`bare`, `parts`, `ts.forEachChild`), a
   climb to a parent and `measure`'s and `target`'s stacks end at the root or a leaf. Outside
   the net, the problems' rename chains (`renamed`, `settled`) end at a finding already on the
   path.

## Untangle check

- Hidden links found: `encoded.ts`' `fitted` and `unitBytes` held their own copies of
  UTF-8's widths beside `text.ts`' `utf8Bytes`, and `utf8Bytes`' window its own 3; all read
  `UTF8_BYTES` now (`unitBytes` after review 6185). `unitBytes`' JSON escape widths, 2 and 6,
  are JSON's, no copy of UTF-8's.
  `bodies.ts`' 2 copied `BATCH_BYTES / CHUNK_BYTES`; it reads them now. The value read hand
  counting keeps its own branches for speed (measured in Node 22: a shared function call cost
  the hand count 15 to 35% past ASCII; the record's fields cost nothing).
- Needless links: `assigned` and a later-values reader would have walked the same targets
  twice; `given` walks them once. `passed`'s own search is `callers`', and `holding` serves the
  three places that resolved a shorthand or a name by hand.
- Surplus: none added; the probes and their scripts are deleted. Review 6185's callback read
  replaced the contextual-type read (`back`) it generalises, not beside it.
- Special cases: none. `INDEXES` and `ADDS` are the library's own names and positions, each
  with its reason; no call site, file or figure is listed.
- Retro-check (Fact 17): the 16 open PRs changing Worker or runner source at d7f5de1df (#6177,
  #6176, #6173, #6171, #6169, #6167, #6166, #6117, #6112, #6110, #6109, #6108, #6107, #6106,
  #6105, #6034), each tree read by main's net and this one: no PR's change gives this net a cap
  main's does not, and #6173, #6171 and #6169 each name the caps it finds in their files (its 3
  in `owner/src/files.ts`, its 19 in `sources/src/check.ts`, the sync's step), so none is left
  once they land. Built work the reads change: `text.ts`, `encoded.ts`, `sync-ignore.ts` and
  `bodies.ts`, here.
- Special cases removed (reviews 6185e and 6185f): `RUNS_PER_QUERY`, a ceiling that was not
  the solver's bound; `callers`' first list a holder, a place or a call was reached with, and
  its empty list kept only while a holder was unknown; and the work list's order as a
  parameter (`Order`), a test-only hook: the order test varies real inputs, its files' read
  order. `argued` gives the parameters an argument binds, an explicit `this` none, to each of
  the five places that indexed `parameters` (`callers`' cut and holder, `passed`,
  `measured`'s callback index, `Modules.delegates`).
- Special cases removed (review 6185d): `settled` with its held partial answers; the
  seen-sets `reached`, `parameters`, `typings`, `calling`, `sourced` and `measuring`; the path
  sets (`within`) of `Modules.origin`, `Modules.value` and `spelled`; `delegatesOf` with its
  `DELEGATES` (now the `delegates` kind); and `STEPS_PER_NODE` with its step count: each a
  rule a search wrote for its own ending, all replaced by the one solver.
- Special cases removed (review 6185c): the depth cut-offs (`recordsOf`' and `measure`'s 8,
  `returns`' 8, `spelled`'s 8, `Modules.origin`'s 32 and `value`'s 64, `delegatesOf`'s 32,
  the findings' 32 twice), each a cycle ended by giving up; each walk ends by what it has
  read (decision 8).
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Mutations

The fixture's lines for review 6185 failed first on the reviewed head: 360 (a running
parameter's step), 364 and 366 (a callback handed by name) and 368 (a cycle) unfound; 362 (a
binding element's step) was found already, read in `declaration`'s last branch, and now holds
the hoisted read.

The fixture failed first on main's net: 115 found of the 144 expected, the new file's
(`w/src/f.ts`) 25 findings unfound, and with them the four `limits-literals-guard.md`'s fixture
held as owed (`c.ts:8`'s 24, `c.ts:20`'s 999, `d.ts:22`'s 150 and `d.ts:23`'s 160), none found
that it does not expect. Each mutation was run once on the built tree, and restored after:

| Mutation | Result |
|---|---|
| a callback's index no measure (`INDEXES` empty) | fails: the fixture, `index < 300` unfound |
| a `let` a measure only by its initializer, as main's `const` | fails: the fixture, `room`'s 304 and `bytes`' 308 unfound |
| a parameter a measure by its default only | fails: the fixture, `over`'s 310 and `most`'s clamp 312 unfound |
| a returned function's calls not followed | fails: the fixture, `maker()`'s 314 and `made`'s 316 unfound |
| a call with no argument not indexed, as before | fails: the fixture, 314 and 316 unfound |
| a member a function is given as not followed (`givenAs`) | fails: the fixture, `f.fits`' 318 and `o.agentsAt`'s 320 unfound |
| `.call`, `.apply`, `.bind` not followed | fails: the fixture, `d.ts`' 160, 322 and 324 unfound |
| `.bind`'s arguments not bound first | fails: the fixture, `bound`'s 324 unfound |
| a tagged template not followed | fails: the fixture, `tag`'s 326 unfound |
| a chosen branch not handed on | fails: the fixture, `apply2(w ? big : small)`'s 328 unfound |
| a record's member read by a key not followed | fails: the fixture, `table[k]`'s 330 unfound |
| a later `=` not read | fails: the fixture, `Late`'s 999 and `lim`'s 334 unfound; `lim`'s 336, beside a measure no longer seen, and `c.ts`' 16 found |
| a later value counted beside a measure (no alternatives) | fails: the fixture, `lim`'s 336 and `c.ts`' 99, 400 and 16 found |
| a list method's addition not read (`ADDS` empty) | fails: the fixture, `caps.push`'s 338 unfound |
| `Object.assign` not read | fails: the fixture, 342 unfound |
| an element's `=` not read | fails: the fixture, `slots[0] = 344` unfound |
| a parameter's record from its callers not read | fails: the fixture, `firstOf`'s 346 and `mostOf`'s 350 unfound |
| no step read | fails: the fixture, 352, 354, 358 and `x = 2 + x`'s 2 unfound |
| a `=` reading the name itself no step | fails: the fixture, `left - 354` and `2 + x` unfound |
| a running value not told apart (its start read) | fails: the fixture, `grown`'s 8 and 4 found |
| no step read, on the tree | passes: the sync's step is `GET_READS` since #6169 (at 2118e6d84, `first += 2`, owed by `untangle/limits-literals-sandbox`); the fixture holds the read |
| a running parameter's step not read (steps in the last branch only, as reviewed) | fails: the fixture, 360 unfound |
| a binding element's step not read | fails: the fixture, 362 unfound |
| a library's callback by name not read (`calledBack`) | fails: the fixture, 300, 364 and 366 unfound |
| a search calling itself, not through the solver (a named arrow `deep` calling itself) | fails: the guard test, `deep:1575` reaches itself |
| a recursive function an `=` holds, an object's field holds, or an accessor reading itself (review 6185e) | fails: the guard test, `again:1268`, `walk:1267`, `depth:249` |
| an answer that loses a member (`heirs` none once it has one) | fails: the fixture, `heirs of w/src/c.ts:36 lost a member it held` |
| no reader put back on the work list when an answer gains | fails: three of the four tests run, the fixture with 27 found of 160 |
| a read asking a search unsolved (no strata) | fails: the fixture, `returns (counted) of w/src/i.ts:8 lost a member it held`, `most`'s return counted before `n` was solved a measure (`i.ts:9`'s 508) |
| `callers` keeps the first list a holder, a place or a call is reached with (review 6185e) | fails: the fixture, `callers of w/src/j.ts:1 lost a member it held`, and the walk test, `g`'s 403 unfound |
| growth and loss told by a count, not the members | passes: equivalent, since every answer only gains (run on 2385753be), so its count grows whenever its members do; with the first list kept too, it fails, `passed of w/src/j.ts:1 lost a member it held (a count)` |
| a list of bound arguments not cut at the parameters | never ends: `g = g.bind(null, 1)` grows a list a run, and the worker dies out of memory after two minutes; the cut is what makes the lists finite |
| an answer restarted from none each run (the solver's own code) | never ends: each run gains, so it runs until the job's timeout (300 s); no body can do this, since only the solver adds to `members` and it never takes away |
| a shorthand's value read by its name (`named`), not resolved as `holding` | fails: the fixture, `lo`'s `2` found at `i.ts:1`, `lo` given itself read as an alternative |
| a parameter's later values not read | fails: the fixture, `max`'s 502 unfound |
| a parameter's later values no measure | fails: the fixture, `n`'s 504 unfound |
| a parameter's later records not read | fails: the fixture, `caps`' 506 unfound |
| a finding names the first parameter read | fails: the order test, `binds fits's bound most` when `l.ts` is read first |
| a call resolved to the function binds the empty list only while its holder is unknown (as 2385753be, review 6185f) | fails: the fixture, `callers of w/src/n.ts:1 lost a member it held`; and the order test (review 6185g), `callers of w/src/k.ts:1 lost a member it held` when `k.ts` is read first, passing when `l.ts` is |
| `callers` keeps the first list, against the order test alone (review 6185g) | fails: `callers of w/src/k.ts:2 lost a member it held` when `k.ts` is read first, and 388 unfound, silently, when `l.ts` is |
| an explicit `this` taken as an argument's parameter (as main) | fails: the fixture, `o.ts`' 516 unfound |
| a read reads every file, not those handed it | fails: the read in parts, `a.ts`' cap given by a read of `b.ts` |
| a read keeps every number literal, not the caps | fails: the fixture |
| a read reads a file again | passes: the same caps, read again; the cost alone tells it |
| a text not marked (after #6183's merge) | fails: #6183's text fixture, `q.ts`' `LIMIT 64` and its query's 300, 400 and 500 unfound |
| `UTF8_BYTES` not in the audit's "Not caps" | fails: the audit's tie test, `platform/contract/src/text.ts:21: UTF8_BYTES.below800 is 2, in no row of the limits audit and not listed as no cap` and its `bmp` and `pair` |
| the four files as on main (the widths, the units and `bodies.ts`' 2 spelled again) | fails: the tree test, `platform/contract/src/encoded.ts:143: 4 steps bytes, a bound` and eight more in files no line owes |

The rows of reviews 6185b and 6185c for `settled`, its held answers, the depths and
`STEPS_PER_NODE` were run on their heads (e14955559 and be2f9e050) and are dropped: the
solver replaced what they mutated.

## Owed

- [x] ~~`untangle/limits-guard-bind`: the `.bind` row's miss. A call typed as a function
  binds the empty list beside a holder's lists, so where its argument is a measure,
  `declaration` and `returns` drop a figure that is an alternative to the parameter. Failing
  case: the row's input, where 500 goes unfound (`t.cut(5)` finds it). The fix needs the net
  to tell which values reach a call typed as the function. It can wait: no Worker or runner
  source passes a figure through `.bind` (the only `.bind(` outside tests is in
  `platform/ci`, binding none), so no cap is missed on the tree, and it gates no
  commitments row (review 6203).~~ Re-scoped by `untangle/owner-bound-wording` (review
  6203a): `platform/owner/guards/cpu.ts` binds outside a test file, and the miss needs no
  `.bind`, so the line below says so and adds that second failing case; nothing of it is done.
- [ ] `untangle/limits-guard-bind`: the `.bind` row's miss. A call typed as a function
  binds the empty list beside a holder's lists, so where its argument is a measure,
  `declaration` and `returns` drop a figure that is an alternative to the parameter. Failing
  case: the row's input, where 500 goes unfound (`t.cut(5)` finds it). Second failing case,
  with no `.bind` (review 6203a): with the row's `cut`, `use({ cut: other })` for another
  function of that type and a real call `cut(3)`, `t.cut(v.length)` still resolves to `cut`,
  so 500 is missed, though `cut` is never reached with `v.length`; a fix made only for bound
  lists does not close this line. The fix needs the net to tell which values reach a call
  typed as the function. It can wait: no Worker or runner source calls `.bind(`, and none
  types a field, parameter or variable as a named function (`typeof f`, as `Tools.cut: typeof
  cut`), so no cap is missed on the tree, and it gates no commitments row (review 6203).
  Searched (review 6204): `grep -E '(:|<|\||&|,)\s*typeof\s+<name>'` over `.ts` in the `src`
  of `contract`, `owner`, `doors`, `gateway`, `sources`, `files`, `postmaster`, `codemode` and
  `starter`, `sandbox/src` and `sandbox/runner`, test files and `test/` and `guards/` left
  out. Each direct hit names a constant or `door.ts`' `unique symbol` (`minted`); the rest are a
  generic's arguments (`ReturnType<typeof f>`, `Parameters<typeof f>` and the like), which
  type no call as the function. A field with a plain function type (`files.ts`' `agentsAt`)
  resolves to a signature with no body, so it misses nothing here (review 6204).

Nothing else of this branch. `untangle/limits-guard-step` is #6169's line
(`limits-literals-sandbox.md`), done here: #6169 merged first (6b3d70798), so this branch,
merged with main 84ea6e281, closes that line as `- [x] ~~…~~` with what was done, and drops
its name, and this branch's own, from the commitments table's `limits` row.

The image's recipe does not move: since #6167 the install takes only what it reads of the
contract, and the sandbox's template test passes at this head with main's `RECIPE`, so no
template build or pin is owed (#6185's sandbox-guards job failed at 03e206734, before that
merge).

## Sources

- The solver's sources (review 6185d): G. A. Kildall, "A unified approach to global program
  optimization" (POPL 1973); P. Cousot and R. Cousot, "Abstract interpretation" (POPL 1977),
  chaotic iteration; F. Nielson, H. R. Nielson and C. Hankin, *Principles of Program
  Analysis* (1999), 2.4 and 6.1, the worklist algorithm; salsa's documentation (on-demand
  queries; fixpoint cycles, `cycle_initial`); stratified negation in Datalog.
- TypeScript 6.0.3's compiler API, the ci workspace's, probed 2026-12-20:
  `getResolvedSignature` of a call through a parameter, a function-typed field, an interface's
  method (the type's signature, no body); `getContextualType` of an object literal and of a
  callback, `getCallSignatures`, `getPropertyOfType`; `getContextualSignature` (not public).
- `limits-guard-bounds.md` (its research, decisions 3 and 4, the owed line closed here),
  `limits-literals-guard.md` (decision 1, the reads, calls and binding tables) and
  `limits-literals-sandbox.md` (#6169, its owed step line), read at d7f5de1df and #6169's
  7b8aa6d77.
- `owner/src/files.ts`' `writerNamed` and fetch cut, `owner/src/owner-do.ts`' `agentsAt`,
  `owner/src/bodies.ts`' `send`, `contract/src/limits.ts`' `BATCH_BYTES`, `contract/src/text.ts`,
  `encoded.ts` and `sync-ignore.ts`, read at d7f5de1df.
- `limits-audit.md`'s "Not caps" and its "Not listed" kinds (protocol: "versions and formats"),
  read at d7f5de1df.
