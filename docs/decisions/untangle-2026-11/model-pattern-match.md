# model-pattern-match as built (2026-12-20)

`untangle/model-pattern-match`, owed by `limits-literals.md` (decision 5 and its owed line),
the guard's `LITERALS` (`limits-literals-guard.md`) and the commitments table's `limits` row: a
model pattern matched in linear time, no backtracking `RegExp` of `.*`s
(`sources/src/ranking.ts`), then its 256 removed or given its reason. Read at main `0204b699e`
(#6151).

## Found (Fact 14, before the build)

- **Who matches a pattern.** `ranking.ts` `matcher` is the one reading of a model pattern, and
  four lists go through it: a ranking's entries (`rankingOf`: the shipped
  `model-ranking.json`, 27 entries, or the owner's `/workspace/model-ranking.json`), a source
  record's `not_interactive` and `credit.free` (`pickable`, called by `owner/src/runs.ts` and
  `sandbox/runner/probes.ts`), and its `routers`' `models` and `to` (`routers.ts`). Every
  record's patterns are a `contract/src/model-record.ts` `MODEL_ID` (1 to 200 printable ASCII
  characters, `check.ts` `MODEL_PATTERN`); a ranking's are printable text of 1 to 256. The 256
  is the one width a pattern had of its own, and the only one an owner's file sets.
- **The 256 bounded nothing.** `matcher` built `^p0.*p1.*…pk$`, which backtracks on a miss in
  about n^k steps for k stars and an id of n characters. Timed on Node 22 here: `*a` six times
  and `*b` (14 characters) against 60 `a`s took 3.6 s; eight times (18 characters) against 50,
  29 s; against 60, over two minutes. A pattern of 256 holds 128 stars, so the width never held
  the cost: it held a file to patterns that could already stall the owner's object for good.
- **What a linear match is.** `*` is the only special character, so a pattern is its literal
  parts between `*`s: the id starts with the first part, ends with the last, and holds the rest
  in order between them. Taking each middle part at its first place after the one before is
  enough. A later place leaves the parts after it no more room, so if any placement fits, the
  first does. That is the glob match of shells and `fnmatch` without `?` or classes, which
  needs no backtracking. Each part's search (`String.prototype.indexOf`) starts where the last
  one ended and stops where it finds the part, so the id is read once a side. That the search
  is linear in the text is V8's (a linear scan for short parts, else Boyer-Moore-Horspool
  falling back to Boyer-Moore when it degrades, `src/strings/string-search.h`, known, not read
  this session); the test checks it on the host: a middle part of 10,001 characters that
  nearly matches at every place of a 1,000,000-character id, which a search comparing the
  part afresh at each place would take 1e10 compares on (about 48 s), must finish within
  the test's class budget (`ci/timeouts.ts`).
- **One difference.** The `RegExp`'s `.` matched no line terminator, so `*` never spanned
  `\n`, `\r`, U+2028 or U+2029. The module's own words (`*` is "any run of characters") say
  otherwise, and no model id holds one (`MODEL_ID` is printable ASCII, and a catalog's ids are
  checked by it). The parts match now spans them, as stated.
- **What bounds a ranking's cost now.** One rank is a pass over the entries, each in time
  linear in its pattern and the id, so a ranking costs its file's bytes plus its entries times
  the id: the owner's file is read whole at most `owner/src/holds.ts` `ADMITTED_FILE_BYTES`
  (2 MiB), its row naming the ranking. Measured on a copy of the new matcher: a 2 MiB file of
  67,650 entries `*z*`, each reading a 200-character id whole twice and missing, is 7 to 17 ms
  a rank here. That cost is the owner's own file's, as many short patterns cost it before this
  change; the 256 never touched it.

## Decided

1. **`matcher` matches the parts in order** (`sources/src/ranking.ts`): no pattern, `id ===
   head`; else the id starts with the head and ends with the tail, the two not overlapping, and
   each middle part is found (`indexOf`) at or after where the last ended, ending by the tail's
   start. Still matched against the id and against its part after the last `/`. No `RegExp`.
2. **The 256 goes** (Fact 15). A pattern's width is its file's: the owner's ranking is bounded
   by `ADMITTED_FILE_BYTES`, a record's patterns by `MODEL_ID`. It never had an audit row (the
   guard excused it by its file, through `LITERALS`), so `limits-audit.md` changes nothing.
   The refusal named no figure and is unchanged.
3. **`matchesAny`** beside `matcher` is the one "any of a record's patterns matches", which
   `pickable` and `routers.ts` each wrote for themselves.
4. **The branch leaves the guard's `LITERALS`** (`ci/guards/limits.test.ts`), its owed line is
   ticked, and the commitments `limits` row's owed cell drops it.

## Proof

`sources/guards/ranking.test.ts`:

- "matches as its regular-expression reading for every pattern the platform ships": every
  pattern of the shipped ranking and of every bundled record's `not_interactive`,
  `credit.free` and routers (40), and eight shapes a part search must get right (parts that
  overlap, a head and tail that overlap, stars side by side), against every pi-ai catalog id
  and each pattern filled, each also behind `v/` and before `/`: the parts match and the
  pattern read as a regular expression (`*` as `[^]*`) agree on all of them.
- "reads the id once, whatever its stars": the 18-character pattern above against 50 `a`s, and
  a middle part of 10,001 characters that nearly matches at every place of a
  1,000,000-character id, within the test's class budget (a few milliseconds on the host).
- "is refused whole when it is no ranking" takes a pattern of 100,000 characters.

Each mutation run once on the built tree, restored after:

| Mutation | Result |
|---|---|
| the backtracking `RegExp` back | fails: "reads the id once", `Test timed out in 5000ms` (it ended at 27 s), and the 100,000-character pattern |
| a middle part's search comparing the part afresh at each place (`indexOf` swapped for a naive scan) | fails: "reads the id once", on its class timeout (review 6154) |
| a part let past the tail's start (`found + part.length > end` dropped) | fails: the reading test, `a*a*a openrouter/auto-beta` and 14 more |
| a head and tail that overlap taken (`end < head.length` dropped) | fails: the reading test, `ab*ba aba` and 3 more |
| the next part searched from the last part's start | fails: the reading test, 927 pairs |
| the part after the last `/` not tried | fails: "places a model at its first entry ...", "is refused whole ..." and the reading test (560 pairs) |
| the 256 back | fails: "is refused whole ...", and the limits guard, `sources/src/ranking.ts:105: 256 is compared with entry["model"].length` |
| `untangle/model-pattern-match` back in `LITERALS` | fails: the limits guard, `LITERALS names untangle/model-pattern-match, which no unticked owed line owes: take it out` |

## Owed

None.
