# limits-guard-values as built (2026-12-20)

`untangle/limits-guard-values`, an open owed line of `limits-guard-bounds.md`: the limits
guard's net (`platform/ci/guards/limits.test.ts`) reading a value given after its declaration
or through a function value, each shape read or decided with its reason, and the caps found so
named or removed with their rows. `untangle/limits-guard-step` rides this branch, at the
coordinator's call of 2026-12-20: the net reading a compound assignment's figure (a loop's
step, `first += 2`), owed by `limits-literals-sandbox.md` (#6169), is a value given after a
declaration too, the same read. Owed by the commitments table's `limits` row. Read at main
d7f5de1df.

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
  `encoded.ts`' `fitted` (2, 3 and 4 bytes, a copy of each other), and a pair's or an escape's
  second unit (`i += pair ? 2 : 1`, `j += p[j + 1] === 92 ? 2 : 1`).

**Each owed shape, read or decided** (the owed lines' order):

| Shape | Here | Why |
|---|---|---|
| a literal compared with, or clamped beside, a parameter holding no measure as main read one | read | `measured`: a parameter whose default or caller's argument is a measure (`over('x'.length)`), so an order and a clamp read it alike |
| beside a `let` | read | `measured`: a `let` any value given to which is a measure (`room`, `bytes += p.length`) |
| beside a callback's index (`owner/src/files.ts`' `index < 16`) | read | `INDEXES`: a parameter the library's contextual signature names `index` or `currentIndex` |
| beside a counter (`i < 306`, `attempt < 3`) | decided: no cap | a position, given figures and its own steps (`limits-literals-guard.md` decision 1) |
| an argument of a call through a parameter's function (`run(fn)` calling `fn(128)`) | read | `callers`: each call through the parameter its value is passed to |
| through a returned function (`maker()('', 8)`, `const made = maker()`) | read | `callers`: each call of the function that returns it, and its holders |
| through an interface's or a type's method or function-typed field (`o.agentsAt(epoch, 4)`) | read | `givenAs`: the member an object literal's field or a class's member is given as |
| through `.call`, `.apply`, `.bind` | read | `.call`'s arguments after the first, `.apply`'s list literal, `.bind`'s bound first |
| through a tagged template | read | the tag's arguments after its strings, each template span |
| through a chosen branch (`apply(w ? big : small)`) or a record's member read by a key | read | `chosen`, and `keyedAt`: the key's reads (`fieldsAt`) |
| a value a later plain `=` gives a name or field, or only its constructor | read | `given`: each value an alternative, counted unless another is a measure |
| an element's `=` (`slots[0] = 344`) | read | `given`'s members: the list its name holds |
| a value a method changes (`caps.push`, `Object.assign`) | read | `changes`: `ADDS`' methods and `Object.assign`'s fields |
| a record or list a parameter takes from its callers, read at a key | read | `recordsOf`: its default and each caller's argument, names followed |
| a running value's step (`first += 2`, `left = left - 8`) | read | `given`'s steps: read where the running value is read as a bound |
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
  parameter whose default or caller's argument is one; a list method's callback index.
- **`given`**, in place of `assigned`: what code gives a declaration after it, found once: each
  later `=`'s value (a constructor's too, an assignment pattern's at its place), each element
  an element's `=` gives the list, each step, and whether it is running. `heldBy` reads the
  values as alternatives; `holds` ends at a running value as before.
- **`changes`** and **`recordsOf`**: a list's or a record's members from `push`, `unshift`,
  `splice`, `Object.assign` and element `=`s, and the records a parameter takes from its
  callers, which `fieldsAt` reads at a key; a property read reads a changed record's field.
- **The step**: `STEPS` (`+=`, `-=`, and a `=` adding to or taking from the name itself); a
  running declaration's steps are read wherever the net reads the declaration as a bound, and
  a finding says `steps first, a bound`.
- **Findings** say `is added to caps`, `is held by lim` (a later `=`), `steps first`, and a
  record passed to a parameter `binds firstOf's bound caps`.
- **The caps the step found**, named or removed: `contract/src/text.ts`' `UTF8_BYTES` (a
  character's UTF-8 width past ASCII, 2, 3 or 4 bytes), read by `utf8Bytes`, by its window's
  size (`3 * text.length` before) and by `encoded.ts`' `fitted`, which held its own copy;
  listed in `limits-audit.md`'s "Not caps" as protocol (a format's). A pair's second unit and an
  escaped slash's are stepped one at a time (`i++` again), as `escapedBytes` steps a pair: no
  figure. `owner/src/bodies.ts`' send steps `BATCH_BYTES / CHUNK_BYTES` chunks a call, the
  figure its 2 copied.
- The guard's header, `literalCaps`' comment and the fixture test's name say the same; the
  reads, calls and binding tables of `limits-literals-guard.md` are corrected where a row said
  owed for what is read. The commitments table's `limits` row drops this line.
- Time: warm, the two nets interleaved in one process on the tree, this one takes 3.9 to 7.4 s
  of CPU against main's 3.3 to 6.4 s (least to least, about a fifth more); the tree test on
  this host 6.1 to 12.6 s against main's 5.2 to 11.3 s, under its medium class's timeout (2.75
  times the ci guards' slowest, 4,943 ms on CI's runner; 17 s on this host). `ours` is cached
  per file, `changes` indexes the changing calls by their target's name once, and `measured`
  reads each declaration once. One run of the whole ci workspace on this host, under load,
  timed the tree test out at 17 s; the next two passed.

## Caps found

On the tree the net finds 233 literal caps in 49 files, against main's net's 210: 23 more,
each in a file an open owed line already owes, so the tree test passes them by that line and
the PR naming them lands its names:

| Where | Found | Named by |
|---|---|---|
| `owner/src/files.ts` 3820 | `index < 16`, the fetch's tags | `untangle/limits-literals-owner` (#6173, `FRONT_SHOWN.tags`) |
| `owner/src/files.ts` 3812, 3823 | `room < 8`, a `let` given a measure | `untangle/limits-literals-owner` (#6173) |
| `sources/src/check.ts`, 19 lines | `argv(..., 16)` and its 8s, 4s and 2 through `type Argv` | `untangle/limits-literals-rest` (#6171) |
| `sandbox/runner/core/sync.ts` 732 | `first += 2` | `untangle/limits-literals-sandbox` (#6169, `GET_READS`) |

`owner/src/files.ts`' `o.agentsAt(Number(epoch), 4)`: the net follows the call through
`SyncIgnoreTold`'s field to `owner/src/owner-do.ts`' arrow and on to `runs.ts`' `agentsAt`,
whose `most` binds SQL's `LIMIT ?`: the text a bound fills, `untangle/limits-guard-text`'s
read. With both reads the 4 is found; #6173 names it (`AGENTS_SHOWN + 1`) either way.

## Decisions

1. **A function value is found from the function** (`callers`). The checker resolves a call
   through a value to a type's signature, so the call cannot name its function; the function's
   value can be followed to every call through it. One search serves every holder: a parameter,
   a member, a name, a return, `.bind`, a list's or a record's slot read by a key. A function
   met again within its own search reads no calls there, as `heirs` reads a class.
2. **What a measure is, not what a figure is** (`measured`). A counter is a position and no
   measure (decision 1 of `limits-literals-guard.md`), so `i < 306` stays none; a `let` or a
   parameter is a measure by the values it is given, as a `const` was by its initializer. A
   callback's index is told by the library's own parameter name, which its contextual signature
   gives, never by ours: a list of the library's names (`INDEXES`), not of our call sites.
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

## Untangle check

- Hidden links found: `encoded.ts`' `fitted` held its own copy of UTF-8's widths beside
  `text.ts`' `utf8Bytes`, and `utf8Bytes`' window its own 3; both read `UTF8_BYTES` now.
  `bodies.ts`' 2 copied `BATCH_BYTES / CHUNK_BYTES`; it reads them now. The value read hand
  counting keeps its own branches for speed (measured in Node 22: a shared function call cost
  the hand count 15 to 35% past ASCII; the record's fields cost nothing).
- Needless links: `assigned` and a later-values reader would have walked the same targets
  twice; `given` walks them once. `passed`'s own search is `callers`', and `holding` serves the
  three places that resolved a shorthand or a name by hand.
- Surplus: none added; the probes and their scripts are deleted.
- Special cases: none. `INDEXES` and `ADDS` are the library's own names and positions, each
  with its reason; no call site, file or figure is listed.
- Retro-check (Fact 17): the 16 open PRs changing Worker or runner source at d7f5de1df (#6177,
  #6176, #6173, #6171, #6169, #6167, #6166, #6117, #6112, #6110, #6109, #6108, #6107, #6106,
  #6105, #6034), each tree read by main's net and this one: no PR's change gives this net a cap
  main's does not, and #6173, #6171 and #6169 each name the caps it finds in their files (its 3
  in `owner/src/files.ts`, its 19 in `sources/src/check.ts`, the sync's step), so none is left
  once they land. Built work the reads change: `text.ts`, `encoded.ts`, `sync-ignore.ts` and
  `bodies.ts`, here.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Mutations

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
| no step read, on the tree | passes: the sync's `first += 2` is owed by `untangle/limits-literals-sandbox`; the fixture holds the read |
| `UTF8_BYTES` not in the audit's "Not caps" | fails: the audit's tie test, `platform/contract/src/text.ts:21: UTF8_BYTES.below800 is 2, in no row of the limits audit and not listed as no cap` and its `bmp` and `pair` |
| the four files as on main (the widths, the units and `bodies.ts`' 2 spelled again) | fails: the tree test, `platform/contract/src/encoded.ts:143: 4 steps bytes, a bound` and eight more in files no line owes |

## Owed

Nothing. `limits-literals-sandbox.md`'s `untangle/limits-guard-step` line, and its name in the
commitments table's `limits` row, are #6169's: once #6169 merges, this PR merges main and
closes them.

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
