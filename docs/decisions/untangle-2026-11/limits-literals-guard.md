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

## What was built

- **The net** (`platform/ci/guards/limits.test.ts` `literalCaps`): a number literal of 2 or
  more, spelled in decimal, is a literal cap where it bounds a measure: compared by order
  with a `.length`, `.size` or `.byteLength`, a call's result, a constant holding one, or a
  sum, difference or product with one (`a.length + b.length`, `Date.now() - started`); the
  end of a `.slice`, `.substring` or `.subarray`; an argument of `Math.min` or `Math.max`; a
  bound of a range quantifier in a pattern literal or `RegExp`'s text, its strings joined as
  a template's or a `+`'s, each value joined in a hole the value's own reading covers; or the
  argument or
  default of a parameter its function, in Worker or runner source, bounds by (compares by
  order, cuts or clamps at, builds a quantifier of with a template or a `+`, or passes to such a
  parameter of another), each call resolved by the checker (`programOf`). Each finding names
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
- **Today's tree**: 281 findings in 77 files, every one in a file those lines name: the
  frozen widths' seven files on `-frozen` (closed re-scoped and owed anew, its destination
  named in words), `sources/src/ranking.ts`' 256 on `model-pattern-match`, the rest on
  `-rest`, which now lists its files. Review 6140's two shapes added four: `owner/src/pages.ts`'
  `room - meta + 2 < 2` twice, `owner/src/files.ts`' `room < 8` (a constant holding a
  difference of measures) and `sandbox/runner/core/pid-lock.ts`' `{1,2}`, the last file now
  on `-rest`.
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
   a measure operand is a measure, and a `+` joins a pattern's text as a template does. A
   quotient or a remainder stays no measure: `x.length / 2` is a position, `% 30` a phase.
   One rule reads both joins (review 6140a, `quantified`): the text's parts joined, each
   value in a hole, and a value is a quantifier's bound where the text before it opens one
   (`{1,`, `{`) and the text after closes it (`}`, `,8}`): a number joined in is found
   (`"{1," + 64 + "}"`), a parameter so joined is a bound (`"{1," + max + "}"`), and a
   figure after a hole (`{${n},8}`) is read too.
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

## Owed

- [ ] `untangle/limits-guard-bounds`: the limits guard reading what it cannot yet, each read or
  decided with its reason: `spelledFigures`' bounds (`limits-literals.md` decision 7: a figure
  in a converted unit, `4 KiB` for 4,096; a figure in JSON; a constant read only in another
  module; an answer's refusal in a field other than `refused`, `why` or `error`), and
  `literalCaps`' (decision 4 here: a literal compared with a name holding no measure it reads,
  a parameter, a `let` or a callback's index; a bound passed through an interface's method or
  bound into SQL's `LIMIT ?`; a pattern's text held in a constant before `new RegExp`), and a
  figure in SQL text a source spells (#6137's `log_capture` triggers, where they land). With
  them, the caps found so, each named or removed with its row once the net reads its shape:
  the owner's files module's fetch cut tags' 16 (`index < 16`) and a sync writer's named
  agents' 4 (`o.agentsAt(..., 4)`).
