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

**Each owed shape, read or decided** (the owed lines' order):

| Shape | Here | Why |
|---|---|---|
| a literal compared with, or clamped beside, a parameter holding no measure as main read one | read | `measured`: a parameter whose default or caller's argument is a measure (`over('x'.length)`), so an order and a clamp read it alike |
| beside a `let` | read | `measured`: a `let` any value given to which is a measure (`room`, `bytes += p.length`) |
| beside a callback's index (`owner/src/files.ts`' `index < 16`) | read | `INDEXES`: a parameter the library names `index` or `currentIndex` at the callback's place in the call's resolved signature (`calledBack`), the callback written in place or handed by name (`tags.filter(firstTags)`) |
| beside a counter (`i < 306`, `attempt < 3`) | decided: no cap | a position, given figures and its own steps (`limits-literals-guard.md` decision 1) |
| an argument of a call through a parameter's function (`run(fn)` calling `fn(128)`) | read | `callers`: each call through the parameter its value is passed to |
| through a returned function (`maker()('', 8)`, `const made = maker()`) | read | `callers`: each call of the function that returns it, and its holders, each place once, so a function returning its own call (`make(n - 1)`) or another's that returns it ends (review 6185c) |
| through an interface's or a type's method or function-typed field (`o.agentsAt(epoch, 4)`) | read | `givenAs`: the member an object literal's field or a class's member is given as |
| through `.call`, `.apply`, `.bind` | read | `.call`'s arguments after the first, `.apply`'s list literal, `.bind`'s bound first |
| through a tagged template | read | the tag's arguments after its strings, each template span |
| through a chosen branch (`apply(w ? big : small)`) or a record's member read by a key | read | `chosen`, and `keyedAt`: the key's reads (`fieldsAt`) |
| a value a later plain `=` gives a name or field, or only its constructor | read | `given`: each value an alternative, counted unless another is a measure |
| an element's `=` (`slots[0] = 344`) | read | `given`'s members: the list its name holds |
| a value a method changes (`caps.push`, `Object.assign`) | read | `changes`: `ADDS`' methods and `Object.assign`'s fields |
| a record or list a parameter takes from its callers, read at a key | read | `recordsOf`: its default and each caller's argument, names followed |
| a search that meets itself (`check`'s callers resting on its record's key, `kinds[kind]`; a record passed on through a recursive call) | read | `settled`: a partial answer is never kept in its memo, and a search met again is read again while its answer grows (review 6185b); `recordsOf` among them, no depth (review 6185c) |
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
  written in place. A declaration met again within its own read holds what was found so far
  there (`settled`).
- **`settled`** (reviews 6185b and 6185c): the one memo of every search that may meet
  itself (`fieldsAt`, `heirs`, `recordsOf`, `changes`, `callers` and `measured`). A search
  met again within its own read answers what it has found so far, none at first, and is
  read again with its answer while that answer grows: a least fixpoint. An answer reached
  through an open search is partial: never kept in its memo while that search is open, but
  held beside the innermost open search it rests on, read from there again while that search
  reads on, dropped when it is read again, and kept with the outermost search of its cycle
  once that one is kept, as Tarjan's components are: each search of a cycle is read once a
  round, not once a path (ten functions calling each other: 154 steps, not a million). The
  library calls a function is handed to (`calledBack`) are part of `callers`' answer, no
  table beside it, and `measured` keeps no open list of its own.
- **Every walk ends by construction** (review 6185c): a search through `settled`, or a work
  list keyed by node, each node once (`callers`' places, by the node, `.bind`'s too; a
  module's import closure); a walk along one path stops at a node already on it. No depth
  cut-off is left (decision 8). The net counts its steps, each search asked for and each
  place its work lists take, and fails past `STEPS_PER_NODE` (8) a node of the source it
  reads: a walk that never ends, or ends after exponential work, fails saying so, not by a
  job's kill. The tree takes 0.03 a node (13,932 steps over 479,084 nodes), the densest
  fixture 0.64.
- **A finding names the first parameter in the source** an argument binds (its file's
  path, then its place), not the first read, so a finding's text is the same in any order
  (review 6185c: `fits`' `max` in `k.ts`, not `most` in `l.ts` read first).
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
  the budget's runner, 19% of its 13.6 s. With every walk ending by construction (review
  6185c), at 864acfce9's merge on this host (calibration 25.0 to 26.3 ms, load 0.9): the first
  workspace's test 2.7 to 2.8 s, the contract's 1.6 to 1.7 s, the owner's 1.6 to 1.7 s, the
  rest under 0.3 s, the whole 0.04 s, against a third (5.4 s) of the 16.3 s the medium class
  gives here; the first is about 2.3 s on the budget's runner, 17% of its 13.6 s.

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
(#6171), and the sync's step is `first += GET_READS` (#6169): neither is owed now.

## Decisions

1. **A function value is found from the function** (`callers`). The checker resolves a call
   through a value to a type's signature, so the call cannot name its function; the function's
   value can be followed to every call through it. One search serves every holder: a parameter,
   a member, a name, a return, `.bind`, a list's or a record's slot read by a key. A function
   met again within its own search reads the calls found so far there, a partial answer that
   is never kept (decision 6).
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
6. **A search through a cycle is a least fixpoint** (reviews 6185, 6185b and 6185c). A search
   met again within its own read answers what it has found so far; that answer is partial,
   so an answer reached below it is kept only once nothing it rests on is still open, and the
   search is read again with its answer while that answer grows. A kept guess made findings
   depend on the order of the reads (`f2`'s and `g2`'s 368 unfound when `f2` was read first;
   `check`'s 370 unfound when `v.length > most` was read before the record's function): a
   guard must never miss silently (Fact 8). One memo, `settled`, holds the rule for every
   search that may meet itself, `recordsOf` among them, so no cache can forget it; `heirs`
   goes through it too, though a class is never its own heir. A cycle's partial answers are
   held beside the search they rest on and kept with its outermost, so a cycle is read once
   a round, linear, not once a path.
7. **The tree read in parts, not a lighter net** (review 6185, the skill's time rule). The
   profile has no read to index once as `handed` is: the cost is the checker's type work,
   spread over the places. A workspace a test splits it with the read unchanged; a net per
   Worker would not be the same net (a callers' read from one Worker reaches a caller in
   another), so it is one net read in parts. A test reads its own part, so `-t` on any one
   still passes or fails on its own; only the whole test judges a stale excuse.
8. **Every walk ends by construction, none by depth** (review 6185c). A depth cut-off ends
   a cycle by giving up, so past it a cap is silently missed (`recordsOf`' 8) or a figure
   unread; and a work list with no seen-check never ends (`callers`' places on `make(n -
   1)`), a hang that names no file. Each walk of the guard and how it ends:

   | Walk | Ends |
   |---|---|
   | `fieldsAt`, `heirs`, `recordsOf`, `changes`, `callers`, `measured` | `settled`: each search once a round; a round again only while its answer grows, which the source bounds |
   | `callers`' holders (`fresh`) and places (`places`) | each holder once (`known`), each place once by its node (`placed`) |
   | `value`, `declaration` (the read) | each node once a way (`reached`), each parameter once (`parameters`), each typed field once (`typings`) |
   | `returns`' branches through local constants | each constant once (`followed`) |
   | `spelled`: a text through what holds it | a holder already on the path is not read again (`within`) |
   | `measure` | its operands, a tree; a name through `measured` |
   | `Modules.origin`: an import chain | a file's name already on the path is none, a cycle (`within`) |
   | `Modules.value`: a constant to its definition | an expression already on the path is none, a cycle (`within`); operands, a tree |
   | `delegatesOf`: a module's import closure | a work list keyed by file, each module once; the delegates grow together until none grows |
   | `renamed`, `settled` (a finding's rename chain) | a finding already on the path ends it (`within`) |
   | the climbs to a parent (`carries`, `chosen`, `wraps`, `joins`, a returner, a scope, `assignment`) and the descents (`bare`, an element access) | the source file's root, or a leaf |
   | the net as a whole | past `STEPS_PER_NODE` steps a node it fails, saying so |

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
| an open cycle's none cached (as 8557a11fa) | fails: the fixture, 368 unfound |
| `settled` keeps a partial `fieldsAt` answer (as 950e41333) | fails: the order test, `check`'s 370 unfound when `k.ts` is read first |
| `settled` keeps a partial `callers` answer | fails: the order test, the returned function's 376 unfound when `k.ts` is read first |
| `settled` keeps a partial `changes` answer | fails: the order test, `Object.assign`'s 378 unfound when `k.ts` is read first |
| `settled` keeps a partial `measured` answer | fails: the fixture, 368 unfound |
| `settled` keeps a partial `heirs` answer | passes: equivalent, a class is never its own heir and `heirs` meets no other search |
| `settled` keeps a partial `recordsOf` answer (review 6185c) | fails: the order test, `Object.assign`'s 378 unfound when `k.ts` is read first |
| `settled` keeps every partial answer as final | fails: the fixture's 368 and the order test |
| no seen-check in `callers`' places (as e14955559) | fails, not hangs: the walk test, `the limits guard's net took 425 steps over 53 nodes, past 8 a node` on `make(n - 1)` |
| `recordsOf` by depth, as before | fails: the walk test, 897 steps over 112 nodes on the walker's eight recursive calls |
| a cycle's partial answers not read again (no Tarjan holding) | fails: the walk test, 6,593 steps over 824 nodes on the ten-function cycle |
| a kept cycle's members not kept with its outermost | passes: the same caps; each member's own read walks the cycle again, 655 steps against 160 over 872 nodes, within the ceiling at ten functions (quadratic, not exponential) |
| a finding names the first parameter read | fails: the order test, `binds fits's bound most` when `l.ts` is read first |
| `settled` reads a search met again once, not while its answer grows | fails: the order test, the recursive `fns[k]!(fns, k, v, 382)`'s 382 unfound |
| a read reads every file, not those handed it | fails: the read in parts, `a.ts`' cap given by a read of `b.ts` |
| a read keeps every number literal, not the caps | fails: the fixture |
| a read reads a file again | passes: the same caps, read again; the cost alone tells it |
| a text not marked (after #6183's merge) | fails: #6183's text fixture, `q.ts`' `LIMIT 64` and its query's 300, 400 and 500 unfound |
| `UTF8_BYTES` not in the audit's "Not caps" | fails: the audit's tie test, `platform/contract/src/text.ts:21: UTF8_BYTES.below800 is 2, in no row of the limits audit and not listed as no cap` and its `bmp` and `pair` |
| the four files as on main (the widths, the units and `bodies.ts`' 2 spelled again) | fails: the tree test, `platform/contract/src/encoded.ts:143: 4 steps bytes, a bound` and eight more in files no line owes |

## Owed

Nothing of this branch. `untangle/limits-guard-step` is #6169's line
(`limits-literals-sandbox.md`), done here: #6169 merged first (6b3d70798), so this branch,
merged with main 84ea6e281, closes that line as `- [x] ~~…~~` with what was done, and drops
its name, and this branch's own, from the commitments table's `limits` row.

The image's recipe does not move: since #6167 the install takes only what it reads of the
contract, and the sandbox's template test passes at this head with main's `RECIPE`, so no
template build or pin is owed (#6185's sandbox-guards job failed at 03e206734, before that
merge).

## Sources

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
