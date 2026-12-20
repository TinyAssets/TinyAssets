# tool-matcher-linear as built (2026-12-20)

`untangle/tool-matcher-linear`, owed by `limits-literals-rest-2.md` (#6171, its research and
its owed line): an owner's tool matcher (`contract/src/acts.ts` `toolPatterns`) matched in time
no star grows, as `model-pattern-match.md` made a model pattern's. Read at main `e59a6f55f`
(#6160); every figure below is of that tree or of this branch built on it.

## Found (Fact 14, before the build)

### Every place a tool pattern, or another `*` glob, is matched

`git grep` of `.*`, `new RegExp(`, `split("*")` and `{matcher}` over `contract`, `owner`,
`sandbox`, `doors`, `gateway`, `sources` (and `desktop`, which runs the runner's code):

| Place | What it matched with | Who writes the pattern |
|---|---|---|
| `contract/src/acts.ts:137-159` `toolPatterns` | wrote each pattern as regular-expression text: a part's `*` as `.*`, its other non-word characters as `.`, a kind's `.` as `\.` | the owner's rule (`actTools`), the agent's own `hooks.json` (`match.tools`) |
| `owner/src/actions.ts:376-377` `decideTool` | `new RegExp(`^(?:${pattern})$`)` per pattern of each act, every decide, in the owner's object | the owner's rules |
| `owner/src/actions.ts:362-366` `hookTools`, then `sandbox/runner/core/decide.ts:98` `matcherOf`, `engine.ts:539` `{matcher}` | the CLI's own hook matcher, `^(?:a\|b)$`, read by the CLI | the owner's rules |
| `sandbox/runner/core/engine.ts:182` `runHooks`, `hooks.ts:350-351` `dispatch` | `new RegExp(hook.matcher)` per hook, every event, in the hooks bundle's dispatcher | the agent's own hooks |
| `sources/src/ranking.ts` `matcher` | parts in order, linear (`model-pattern-match.md`) | the owner's ranking, records |
| `sandbox/runner/core/engine.ts:885-890` `matches` (`isKept`, `keptFiles`) | `new RegExp` of a segment's pieces joined by `[^/]*`, flags `su`: backtracking | records' kept paths, a session id filled in (no `*`: `SESSION_ID`) |

Not one more copy of the reading, each for its reason:

- `contract/src/sync-ignore.ts` (the owner's `.ta/sync-ignore`) reads git's language (`**`,
  classes, `?`, `/` anchoring, negation), not this one, with no `RegExp`, held to its own
  measured cost (`sync-ignore-wildcard.md`).
- `contract/src/text.ts:127` and `egress-scope.ts:1030`: a trailing `*` only, `startsWith`.
  `sources/src/check.ts:757` (`forbid_env`): a trailing `*` only, a record's.
- `contract/src/run-events.ts:185` and `wake-records.ts:222,415,424` read regular expressions,
  not globs, from platform data (records, `wake-kinds.json`), none an owner's.
- `doors` and `gateway` match no tool pattern.

### The engines' own matchers

The CLI decides which calls reach its hook by our `{matcher}`, so its reading is in the path:

- **Claude Code** (https://code.claude.com/docs/en/hooks, read 2026-12-20, "Matcher
  patterns"): a matcher with any character beyond letters, digits, `_`, `-`, spaces, `,` and
  `|` is "JavaScript regular expression, unanchored", tested with `RegExp.prototype.test`.
  Ours always holds `^`, so it is a backtracking JavaScript expression.
- **Gemini CLI 0.66.0** (`packages/core/src/hooks/hookPlanner.ts:104-113`, read 2026-12-20):
  `new RegExp(matcher).test(toolName)` at every match, so compiled each call too.
- **Codex 0.166.0** (`codex-rs/hooks/src/engine/matcher.rs`, read 2026-12-20): Rust's `regex`
  crate, compiled once at discovery. Its search is by automata, linear, but it has no
  lookaround and no back-reference, so an expression an engine shares can use neither.
- **pi**: our own template (`sources/records/pi.json` `decide.template`):
  `new RegExp("{matcher}")` once at load, `.test` each call.

Timed on main's reading (Node 22.23.5, this host, `ta-work/tool-matcher-linear/time-old.mjs`):
`mcp:` and `*a` 4 to 8 times then `:*`, against `mcp__` and 55 `a`s (60 characters, a miss):
6 ms, 35 ms, 237 ms, 1.7 s and 10.6 s, each star about six times the last. #6171's form (a
`b__.*` tail) took 36 s. The door's `TOOL` bounds a name to 256 characters, which bounds
nothing here: 60 is enough.

### The semantics each place relies on

Every place matched the same text the same way, so one reading holds them all:

- **Anchored whole**: `decideTool`'s `^(?:p)$`, `matcherOf`'s `^(?:a|b)$` (the dispatcher read
  that one too).
- **Case**: no flag, so case counts.
- **`*`**: `.*`, any run of characters but a line terminator (no `s` flag).
- **A part's other non-word characters** (`-`, `.`, `TOOL_MATCHER`'s alphabet): `.`, any one
  UTF-16 unit but a line terminator (no `u` flag).
- **Escaped**: a kind's `.`; nothing else needed escaping, because a kind's name is
  `[A-Za-z0-9_.-]` and a prefix or join `[A-Za-z0-9_]` (`sources/src/check.ts` `TOOL_NAME`,
  `NAME_PART`), and a rule's part is `TOOL_MATCHER`'s.
- **Line terminators, the one difference.** No literal holds one, so a name with one matched
  no pattern before; read as globs, `*` and the any-one character take it. A name at the
  owner's door is `TOOL` (`[A-Za-z0-9_.:-]`), so the door's answers are the same. A name at the
  dispatcher is a tool a model called, and each engine's model API names tools in letters,
  digits, `_`, `-` (and `.`, `:` for Gemini) (known, not read this session; #6171 names the
  model APIs as what bounds a tool's name, its `TOOL_MATCHER` note): none holds one. The model
  pattern's reading spans them already (`model-pattern-match.md`), so one reading spans them
  everywhere.
- **The kept paths' `su`**: a segment's part holds no `/` (split on it), so `[^/]*` is any run;
  the `u` flag compares by code point, which differs from a unit compare only on a lone
  surrogate, which neither a record's path, a session id (printable ASCII) nor a name read
  from the disk (decoded from UTF-8) holds.

### One matcher, and where

`model-pattern-match.md`'s matcher is the glob match of `fnmatch` without classes: the parts
between stars, each taken at its first place after the last, no backtracking. A tool pattern
is that and one more thing, a character standing for any one, which `indexOf` cannot search.
The leftmost argument still holds for it: a part is of fixed length, so a later place leaves
the parts after it no more room. So the one matcher is the model's, in `contract`
(`contract/src/glob.ts` `globMatcher`), with the any-one character a pattern's syntax states
(`?` for a tool pattern, none for a model pattern or a kept path, whose `?` is itself). A part
with no any-one character is still found by `indexOf`, so the model test's 1,000,000-character
id stays linear; one with it is compared at each place in turn, at most the room left times
the part and nothing for a part wider than the room. Each part found takes its length of the
name, so a pattern costs at most the name squared plus its own length: at the door, a name of
at most 256 (`TOOL`).

The tool pattern stops being regular-expression text: `toolPatterns` writes a glob of the
CLI's name, `?` for each any-one character. No owner or agent writes a `?` (`TOOL_MATCHER`), and
no kind, prefix or join holds one.

### A CLI's matcher

The CLI still takes a regular expression, and three of the four backtrack. No expression in
the syntax Codex shares holds the parts-in-order match without backtracking (the atomic
lookahead trick needs lookaround and back-references). But the CLI's matcher only decides which
calls reach the hook, and the hook's door decides each call by the pattern itself
(`decideTool`), letting through a call no rule's pattern matches. So the CLI is handed a
pattern taking at least the glob's names (`hookAlternative`): the stars and all between the
first and the last as one `.*`. With one `.*` a backtracking engine tries each place of the
tail once: the name times the tail. A pattern of one star or none is written exactly as
before, so the common rule's CLI matcher is unchanged (`mcp__gmail__send_.*`). A wider one sends
the hook calls it did not before; each is a door call answered "let it be".

The wire stays regular-expression text (`hookTools` answers the CLI's alternatives, which the
runner joins), so a runner already shipped reads the new owner's answer as it read the old.
The join (`decide.ts` `matcherOf`) was the other half of the CLI's matcher, in the runner,
while the owner wrote its alternatives: both now sit in `acts.ts`.

### Cached or compiled once

- `decideTool` builds each act's patterns from the policy on every decide (`actTools`) and
  compiled each into a `RegExp` there (V8 keeps compiled expressions by source in its
  compilation cache, known, not read). Now each is split there instead, linear in the pattern;
  no cache is needed for that, and none is kept.
- The dispatcher compiled each hook's expression on every event; now it splits each pattern.
- `hookTools` runs at each run's start check; Gemini compiles our matcher at every call, pi
  once at load, Codex once at discovery, Claude Code is not said.

Timed on the built matcher (`ta-work/tool-matcher-linear/time-new.ts`, 1,000 runs each): the
8-star pattern against the 60-character name, 10 µs a match (warmup included), against a
256-character name 6 µs; 100 stars, 5 µs and 20 µs; the CLI's expression for 8 and for 100
stars against 256 characters, 0.2 µs. A 62-character part with an any-one character nearly
met at each place of a 256-character name, 124 µs.

## Decided

Each fix above the problems it removes (the untangle skill's step 2 and 3):

1. **`globMatcher`** (`contract/src/glob.ts`) is the one reading of a `*` glob: parts in order,
   each at its first place, `one` the any-one character or none.
   - Three copies of the reading: `ranking.ts` `matcher` (linear), `engine.ts` `matches`
     (a backtracking `RegExp` of `[^/]*`) and the tool patterns' `.*`, each with its own
     cost.
2. **`toolPatterns`** writes globs of the CLI's names; **`matchesTool`** is the one match of
   them, read by `decideTool` and the dispatcher; the run's hooks file carries the patterns
   (`RunHook.tools`), not an expression. Its key's every writer and reader moves with it:
   `engine.ts` `runHooks` writes it, `hooks.ts` `dispatch` reads it, and
   `sandbox/runner/runner.test.ts` both expects each engine's hooks files with it and writes
   one by hand (review 6176; `git grep` finds no other, in code, tests, fixtures, templates or
   docs). A run's hooks file is written and read by one runner digest (its start writes it,
   its dispatcher is that digest's hook program), so no file of the old key meets the new
   reader.
   - `decideTool` and `dispatch` each compiled the pattern text into a `RegExp` themselves,
     relying on how `toolPatterns` spelled it (a hidden link), and backtracked on its stars.
3. **`hookAlternative`** writes a pattern as a CLI's matcher's alternative, its stars one
   `.*`, and `hookTools` answers those; **`hookMatcher`** (`decide.ts` `matcherOf`, moved
   beside it) anchors them. `decide.test.ts`'s case for it, "matches exactly the tools it is
   given", is consolidated into `tool-patterns.test.ts` "hands a CLI the matcher it read
   before ...": for each record, the matcher takes a kind and three MCP names (two by a `*`,
   one by its any-one characters) and refuses a kind with a character before or after it, an MCP
   name no alternative names and a name past its alternative's end, as the removed case did
   for `Bash` and `mcp__gmail__send_.*` (`Bashful`, `xBash`, `mcp__gmail__read`).
   - The CLI's matcher was the owner's patterns verbatim, so three engines backtracked on them.
   - Its alternatives were written in the contract and anchored in the runner: one matcher in
     two modules.
4. **`sources/src/ranking.ts` `matcher`** and the kept paths (`isKept`, `keptFiles`) read
   through `globMatcher`; `ranking.ts`'s own copy and `engine.ts` `matches` (then a
   one-line wrapper) go.

Left: none. The diff adds no shim, alias, copy, one-caller parameter, test-only hook, optional
binding or special case; `globMatcher`'s two searches are each a cost the system needs (a
part with no any-one character searched in linear time, for a model id of any length).

## Proof

`contract/guards/tool-patterns.test.ts`:

- "matches as its regular-expression reading, and its hook's matcher takes those names": 1,500
  seeded patterns for each of the four records' names and for a kind holding `.` and `-`, each
  part up to 5 of `a b _ - *` (a tool part `.` too), each against its kinds' names, 30 names
  filled from it and 60 more: 1,995,000 pairs, 245,797 taken. `matchesTool` and main's
  reading agree on every one, and the CLI's expression takes every name `matchesTool` does.
- "hands a CLI the matcher it read before, for a pattern of one star or none": for each
  record, its kinds and four such tools, `hookAlternative` is main's expression.
- "is matched in time no star grows, by the door and by a CLI's hook": 8, 9 and 100 stars
  against 60 and 63 characters, the any-one part above, and 100,000 stars against 256
  characters, within the test's class budget.

`sources/guards/ranking.test.ts` holds the model reading, now with a `?` among its shapes (a
model pattern's `?` is itself, which the shared reading's `one` could break), and
`sandbox/runner/core/sync.test.ts` the kept paths.

## Mutations

Each run once on the built tree (`2212552f2`; `hookMatcher`'s row at `0db23062e`, the hooks
file's at review 6176's fix), restored from git after (`ta-work/tool-matcher-linear/mutate.py`).
The tests fail first by the first row: it is main's reading.

| Mutation | Result |
|---|---|
| the backtracking match back (`globMatcher` a `RegExp` of `.*`s) | fails: "is matched in time no star grows" (it ran 59 s, past its class budget, then the 100,000-star pattern was too large an expression), and the ranking's "reads the id once" (`Test timed out in 6000ms`) and "is refused whole" |
| a CLI's matcher keeping every star (`hookAlternative` as main's expression) | fails: "is matched in time no star grows", the 8 stars taking 9 s before the CLI's matcher refused the name its door decides |
| the next part searched from the last part's start | fails: the reading test, and "is matched in time" (`expected true to be false`) |
| a head and tail that overlap taken (`end < head.length` dropped) | fails: the reading test |
| a part with no any-one character searched at each place (`indexOf` not used) | fails: the ranking's "reads the id once" (`Test timed out in 6000ms`) |
| a tool pattern's any-one character read as itself (`matchesTool`'s `one` null) | fails: the reading test |
| a run's hooks file keeping the old `matcher` key beside `tools` (review 6176) | fails: `sandbox/runner/runner.test.ts` "writes each run the dispatcher's own file of the agent's hooks ..." |
| `hookMatcher` unanchored | fails: "hands a CLI the matcher it read before ..." |
| `decideTool` back to `new RegExp(^(?:p)$)` of each pattern | fails: `owner/test/actions.test.ts` "decides the call as each act it is ..." and "tells the owner once an asker and act ..." |
| `hookTools` answering the patterns, not the CLI's alternatives | fails: `owner/test/actions.test.ts` "names the tools the hook matches ..." |
| the dispatcher back to one `RegExp` of its hook's patterns | fails: `sandbox/runner/core/hooks.test.ts` "runs a tool event's hook only on the calls its match names" |
| a model pattern read with `?` as any one character | fails: the ranking's reading test, 4,110 pairs |
| `isKept` comparing a segment whole | fails: `sandbox/runner/core/sync.test.ts`, 12 tests ("what a resume reads of an engine's store ..." among them) |
| `keptFiles`' walk comparing a segment whole | fails: `sandbox/runner/core/sync.test.ts`, 6 tests ("what a resume reads of Gemini's chats ... is found in a home by those files alone" among them) |

## Recipe

The sandbox recipe does not move: `template.test.ts` "is the recipe the next build will
produce" passes on this branch. The recipe holds the image (the template, its build and what
the probes read); the runner, the hooks bundle among it, ships by digest from the Worker
(`sandbox/runner`), so this change rides the sandbox Worker's next deploy and no image build
or pin is owed. The desktop app's runner is built from the same code.

## Owed

None. `untangle/tool-matcher-linear` is done here: #6171's owed line for it is ticked in
`limits-literals-rest-2.md` once #6171 is on main and merged in.
