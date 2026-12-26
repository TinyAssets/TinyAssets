# image-limits-link as built (2026-12-20)

`untangle/image-limits-link`, owed by `package-directory-2.md` (Found 5): a new derived limit
in `contract/src/limits.ts` moved the sandbox image's recipe and its pin, since the image's
install of its engines took the module in and kept each derived export. The install now reads
only what it needs.

## Research first (Fact 14)

Each figure read on `main` at 4fc1107c6, with the workspace's esbuild (0.28.2), building the
install as the image's build does (`sandbox/build/bundle.mjs` `engines`).

### What the install takes from the contract, and by what path

The image stages one script of ours, `install-engines.mjs`, the bundle of
`sandbox/template/engines.ts` (`image.ts` `staged`); `RECIPE` and the tag hash its bytes. At
4fc1107c6 it is 45,148 bytes (SHA-256 `80901b2d…`) from 14 modules. Two paths reach
`limits.ts`:

- `engines.ts` → `runner/core/install.ts` → `runner/core/spawn.ts`, which imports
  `HEARTBEAT_MS` for `KILL_GRACE_MS`;
- `install.ts` → `runner/core/engine-env.ts` → `sources/src/run-env.ts` (for `RUN_BASICS`)
  → `contract/src/text.ts` (run-env's `forbids`), which imports `AGENT_ID_CHARS` and
  `PRINCIPAL_CHARS`, and `contract/src/refusal.ts`; and `limits.ts` imports `ids.ts`
  (`SHA256_HEX`).

### What it reads, each name and its reader

Of the contract, the install's code reads two names: `HEARTBEAT_MS` (`spawn.ts`
`KILL_GRACE_MS`, the grace between a CLI check's SIGTERM and its SIGKILL) and `sha256Hex`
(`contract/src/digest.ts`, read by `sources/src/lock.ts`'s check of a lock's digest). Of the
sources, `RUN_BASICS` (`engine-env.ts`). Nothing reads `text.ts`, `refusal.ts`, `ids.ts` or
any other name of `limits.ts`. (The runner's bundle reads many more limits, `CHUNK_BYTES`,
`SYNC_BODY_MAX`, `EGRESS_BODY_MAX`, `SIGNIN_PASTE_MAX`, `LEASE_TTL_S` and others, but the Worker
ships it beside the image, never in it: it moves the pair, not the recipe.)

### What it carries, and why

esbuild drops an unread top-level statement only when it can prove the statement free of
effects. It cannot for arithmetic on numbers (`4 * 1024 * 1024`, `CLIENT_WAIT_MS / 2`,
`SHA256_HEX + 1 + 7 + 1`), a call (`Object.freeze(…)`) or `new RegExp(…)`; it can for a
literal. So the bundle carried 26 of `limits.ts`'s 87 exports (every arithmetic one, and the
two it imports), the whole of `refusal.ts`'s `REFUSALS` table and code lists (about 330 lines),
`text.ts`'s and `ids.ts`'s `RegExp`s, `schema.ts`'s `VENDOR_KEYS`, none of them read. At
4fc1107c6 the tree's tag is `s5a015cb6e45fe005`; adding `export const UNREAD_PROBE =
CLIENT_WAIT_MS / 3` to `limits.ts` made it `s36701286b4c5c32f`, and `export const
UNREAD_TABLE = Object.freeze({ a: 1 })` to `refusal.ts` made it `s18da4cde4cd28d4f`. So the
same link holds for every module the install's imports reach, not `limits.ts` alone.

### The shapes, each with its cost

1. **The bundler already drops it, and the recipe hashes the wrong input.** Measured false:
   esbuild keeps it, `minifySyntax` folds none of it (the same 26 exports kept), and the recipe
   hashes the staged bundle, the bytes the image runs: the right input.
2. **The runner's limits in their own module that `limits.ts` re-exports.** The runner's
   limits include arithmetic ones (`CHUNK_BYTES`), so a module of them still rides along; the
   re-export is a second path to each value (an alias); and `text.ts` still brings `limits.ts`
   in through `run-env.ts`. Fixes neither path.
3. **esbuild's `pure` list (`Object.freeze`, `RegExp`).** Drops the tables but not arithmetic,
   so a derived limit still moves the image; a list of functions in the bundler to keep.
4. **A bundler plugin that evaluates `limits.ts` to literals.** A special case for one module,
   and the bundle no longer holds the source's text.
5. **Derived limits written as literals.** A copy of each value, the hidden link the
   limits-literals work removes.
6. **Chosen: the contract's and the sources' packages declare their `src/` modules free of
   side effects (`sideEffects`, as amended below), and the lease's two limits are a module of
   their own.**
   A bundler then leaves out a module whose exports nothing reads (`text.ts`, `refusal.ts`,
   `ids.ts`, `limits.ts` once nothing reads it), and keeps an included module's statements as
   before. The install's one limit, `HEARTBEAT_MS`, comes from `contract/src/lease.ts` with
   `LEASE_TTL_S`, the lease's life that it renews (the two change together: the heartbeat
   is "well inside the lease's TTL"), so no other limit rides along. Measured on a prototype:
   the install's bytes no longer move with either addition above, and do with a new heartbeat.
   Costs: every reader of the two (13 sources, 5 tests and helpers) imports them from
   `lease.ts`; every bundle of the contract (the runner's, the probes', the hooks', the
   Workers' through wrangler) may leave out modules nothing reads, the same behaviour since
   no `src/` module does anything on import: the module-state rule, which this change makes
   total (`ci/kit/module-state.ts`, review 6167b), refuses every statement that runs code at
   load in every `src/` and exempts nothing of these two; it lets every import be, so the
   side-effects guard refuses in a flagged `src/` an import there for its effect alone
   (review 6167a, 1). The install's own bytes move once (the recipe and the pin with them),
   and the pair moves as with any runner change.
   Checked against the owed line: a limit added to `limits.ts` that the install never reads
   leaves the recipe and its pin alone; one it reads (the lease's) moves them.

### The flag's reach (review 6167, 2)

`"sideEffects": false` covers every file under the nearest `package.json`, not `src/` alone,
and outside `src/` the claim was false: `sources/test/claude-fake.mjs` starts an HTTP server
at load, `sources/test/temporary.mjs` is imported by the desktop's and the runner's tests,
and both packages hold vitest files, a guard file, a CLI (`contract/requests.ts`,
`sources/write-records.ts`) and a config. Measured with esbuild 0.28.2 on a scratch package:
the field also takes an array of paths that *have* effects, `./`-rooted globs where `*` stays
in one directory and `**` spans them (`./*` matched a root file and nothing below it); a glob
without `./` matches at any depth (`*.ts` matched every file); a `!` pattern negates nothing
(`["!./src/**"]` marked every file free). The shapes:

1. **A guard reading every script of a flagged workspace.** Tests, the fake server and the CLIs
   do run at load, so the claim cannot be made true of them; it can only fail.
2. **A `package.json` in each `src/`.** Node takes a module's type from its nearest
   `package.json`, so each would repeat `"type": "module"`, a second package root per
   workspace for one field.
3. **Chosen: the array, naming every file outside `src/` as having effects** (the contract:
   `["./*", "./guards/**"]`; the sources: `["./*", "./guards/**", "./test/**"]`), so the
   claim is `src/`'s alone, which the module-state rule holds. Its cost: a new top-level
   folder of scripts would be claimed free until listed, so the guard asks esbuild itself which
   of each flagged workspace's scripts it marks free (each imported for its effects alone, as a
   module that has one) and holds that set to `src/` exactly: no copy of the glob rules.

### The hold made total (review 6167b)

The module-state rule read a value's outer kind and passed what was under it: a template's
spans (`${f()}` passed), a computed key, a regex's or a symbol's text, a class's heritage
(`extends mixin()`) and computed member names, and decorators. The import rule read "binds
nothing" as "no import clause", so `import {} from`, an import of types alone (which
`verbatimModuleSyntax` keeps as `import {} from`) and every `export ... from` passed. Two
shapes were researched.

1. **No flag, each module written so esbuild drops it unaided.** Without the flag each bundle
   carries the modules "What moved" lists below (at bc7f892d5): the hooks 32 more (20 scripts
   and the 12 source records), the runner 5, the probes 4, the install 5. What keeps the
   scripts, counted at 36598e4d6: in the hooks' 74 `Object.freeze` calls, 16 arithmetic, 12
   `new RegExp`, 1 template; in the install's 24 arithmetic, 10 `Object.freeze`, 6
   `new RegExp`, 1 template (a record is kept with the script that reads it). A call takes
   `/* @__PURE__ */`, but arithmetic takes nothing: esbuild keeps `12 * 1024 * 1024` unread,
   and folds it only with `minifySyntax` and only in a module that imports nothing
   (`limits.ts` imports `ids.ts`, so its derived limits stay). Dropping them unaided means
   writing each derived limit as a literal copy of its arithmetic, a copy of a value the
   untangle skill forbids. Rejected.
2. **Chosen: the flag stays, the hold default-deny and total.** The rule reads a top level
   through three tables, `STATEMENTS`, `EXPRESSIONS` and `MEMBERS` (a literal's or a class's),
   each naming every kind TypeScript has there as allowed, refused or read further;
   `module-state.test.ts` enumerates TypeScript's runs of kinds (statements `Block` to
   `MissingDeclaration`; expressions, literals, JSX and the tokens that stand as one; the
   parser's object-literal and class members) and holds that each table names each, so a kind
   no one has read is refused. Where a value is made a primitive (a template's spans,
   arithmetic, comparison, a computed key, `Symbol`'s description, a regex's text) it must be
   one already, read back through `const`s, frozen records' fields and imports from another
   `src/` to its literal (the rule reads all `src/` together for that), or a JSON module's data,
   which only the built-ins' `toString` makes one. No literal holds `toString`, `valueOf`,
   `Symbol.toPrimitive`, `__proto__` or a getter; a computed key whose text the source does not
   show may hold only a primitive; `Object`, `RegExp` and `Symbol` must be the built-ins. A
   class extends a name alone, has no decorator, static block, static hook, or static that is
   not readonly. A pattern (`const { a } = X`) is refused: it reads what it takes apart. The
   import rule refuses an import or an export-from whose run-time bindings are empty and puts
   `export *` and `export * as` through the whole-module check.

The hold found four texts built by a call at load, which the old rule's unread template spans
had passed; each is now a function that builds it when said: `outsideHostWords()`
(`contract/src/egress-scope.ts`, a list's `slice` and `join`), `codeComputeLimit()`
(`owner/src/codemode.ts`, a number's `toLocaleString`), `agentsOwnerOnly()`
(`owner/src/paths.ts`, a `join`) and `liveState()` (`owner/src/runs.ts`, a `map` and a
`join`). Every other value in every `src/` already held.

Each way found to run code at load past the rule, by trying, is a "sees code run at load" case
in `module-state.test.ts` (69), or a self-check case of the cross-file read or of `forEffect`:
template spans, computed keys, regex and symbol texts that call; a coerced name from a
package, an unattributed JSON import, a frozen record, a function or a class; a field read
past a spread; `+`, `-`, `==` and arithmetic on such; `extends mixin()` and
`extends Base.Inner`; computed member names; decorators on a class, a member, a parameter;
static `toString`, `valueOf` and `[Symbol.toPrimitive]`, and a static computed key that may
name one; compound and logical assignment, `in`, `instanceof`; a literal's hook, getter,
setter, `__proto__`, or unseen key on a function; a shadowed `Object`, `RegExp` or `Symbol`, and
optional calls of `Object.freeze`; a spread of an import from a package or of a value made by
a call, a list's spread; destructuring; a tagged template, `void`, `typeof`, a conditional,
`import()`, a class expression with a static block, a const enum member made by a call,
`export default` of a call or of a getter's record, `import x = require()`, a namespace,
`using`, a label; and from another module: a name it took from a package, a class, a function,
a record's field of a package's value, a re-export from a package, a file outside `src/`, and
a cycle. What a source's text cannot show stays outside the rule, said in its header: a value
that throws at load (a BigInt mixed with a number, a regex text that does not parse, a symbol
made into text, a `const` read before it is bound), what a class from outside `src/` runs when
one extends it (a getter on its `prototype`; a class is never made a primitive), and a built-in
changed before load by code outside every `src/`.

### A module's default taken by name (review 6167c)

`import { default as X } from "pkg"`, `export { default } from "pkg"` and
`export { default as Q } from "pkg"` take the module's default, as `import X from "pkg"` does,
yet `forEffect` read them as named imports and let them be. It now reads any run-time element
whose imported name is `default` (`(propertyName ?? name).text`) as taking the module whole.
Each twin was checked, each a self-check row: the string-named `{ "default" as Y }` on an
import and an export (the same `text`), `default` beside other names, `{ type default as T }`
(a type: it binds nothing, so it is an import for its effect alone), `export * as default`
and `import defer * as` (namespaces, whole already), and a default from a flagged `src/` or a
JSON module (let be, as `import X from` is). The other ways a module is loaded are
module-state's: `import x = require()` is a statement that runs at load, and `import()` at top
level a call; inside a body either runs when called, not on import.

## Problems found (untangle step 2), with the fix above each

- **The contract's and the sources' packages say their `src/` modules do nothing on import**
  (`sideEffects`, every other file named as having effects): the module-state rule holds
  their statements, and `ci/guards/side-effects.test.ts` their imports (none for its effect
  alone) and the flag's reach to `src/`.
  - The install carried `refusal.ts`'s whole table, `text.ts`'s and `ids.ts`'s `RegExp`s and
    `schema.ts`'s `VENDOR_KEYS`, none read: a new refusal code moved the image.
  - `engines.ts` said the image's tag follows the install's code and its records alone, and
    `template.test.ts` held that for the records only; nothing held it for the contract.
  - The module-state rule passed what was under a value's outer kind, and the import rule
    every import with a clause and every export-from (review 6167b): both now read every part,
    by tables of every kind, and refuse what they have not read.
  - Four texts in `src/` were built by a call at load (`OUTSIDE_HOST_WORDS`,
    `CODE_COMPUTE_LIMIT`, `AGENTS_OWNER_ONLY`, `runs.ts`'s `LIVE`); each is a function now.
- **The lease's life and heartbeat are `contract/src/lease.ts`'s.**
  - `spawn.ts`'s one read of a limit took in `limits.ts` whole, its 24 arithmetic exports
    with it: Found 5.
- **The template test's copy of the tree holds `contract/package.json`**, an input of the
  install's build now; without it the copy's tag is not the tree's.

## As built

- `platform/contract/package.json`: `"sideEffects": ["./*", "./guards/**"]`;
  `platform/sources/package.json`: `"sideEffects": ["./*", "./guards/**", "./test/**"]`.
- `platform/contract/src/lease.ts`: `LEASE_TTL_S` and `HEARTBEAT_MS`, gone from `limits.ts`;
  every reader imports them from it (`sandbox/src/control.ts`, `slots.ts`; the runner's
  `users.ts`, `protocol.ts`, `runner.ts`, `core/spawn.ts`, `core/frames.ts`; the desktop
  runner's `run.ts`, `device.ts`; the owner's `files.ts`, `runs.ts`, `signins.ts`,
  `launch.ts`; and their tests). The limits audit's rows tie them through those files'
  imports, unchanged.
- `platform/ci/guards/side-effects.test.ts`: the contract and the sources carry the flag;
  the module-state rule exempts nothing of a workspace that does; and esbuild marks free each
  such workspace's `src/` scripts and no other script of it; and no import or export-from in a
  flagged `src/` is there for its effect alone (one that binds nothing at run time, or a whole
  module from outside the flagged `src/`s, but a JSON module or a Node built-in).
- `platform/ci/kit/module-state.ts`: the rule reads each top level by `STATEMENTS`,
  `EXPRESSIONS` and `MEMBERS`, every part of each value, and every `src/` together for a name
  another made (above); `ci/guards/module-state.test.ts` holds that the tables name every kind
  and sees each way found to run code at load.
- `outsideHostWords()` (`contract/src/egress-scope.ts`, read by `doors/src/connect.ts`),
  `codeComputeLimit()` (`owner/src/codemode.ts`), `agentsOwnerOnly()` (`owner/src/paths.ts`,
  read by `files.ts`) and `liveState()` (`owner/src/runs.ts`), each built when said; the
  limits audit drops `OUTSIDE_HOST_WORDS`'s row (no number in it at load) and the owner-object
  spec names `agentsOwnerOnly`.
- `platform/sandbox/guards/template.test.ts`: the install's bundle carries what it reads of
  the contract and nothing else of a module its imports reach (an unread arithmetic limit in
  `limits.ts` and an unread frozen table in `refusal.ts` leave its bytes as they were; a new
  heartbeat moves them), checked on the install's bytes, which the tag and the recipe take
  whole (the case beside it holds that a change to the install moves the tag); `RECIPE`
  moves.

### What moved, at 4fc1107c6, at bc7f892d5, and at bc7f892d5 without the flag

Each bundle built by `sandbox/build/bundle.mjs`'s own `build` and `engines` (esbuild 0.28.2,
the workspace's `node_modules` as `npm ci` installed it in review 6167), in the worktree at
each commit; "without the flag" is bc7f892d5 with `sideEffects` taken out of both
`package.json`s. A module is carried when the output holds its section (esbuild opens each with
a `// <path>` comment); a bundle reads more modules than it carries.

| bundle | 4fc1107c6 | bc7f892d5 | bc7f892d5 without the flag |
|---|---|---|---|
| the install (`install-engines.mjs`, in the image) | 45,148 (`80901b2d…`), 14 modules | 28,879 (`a6c49693…`), 10 | 45,207 (`9d1cbe96…`), 15 |
| the runner (the pair) | 1,382,181 (`84790c46…`), 177 | 1,270,662 (`26cdb302…`), 173 | 1,381,882 (`7328341c…`), 178 |
| the probes (the pair) | 6,379,447 (`584d2f81…`), 868 | 6,378,074 (`af44a74f…`), 865 | 6,379,297 (`71204fa8…`), 869 |
| the hooks (in the runner) | 134,619 (`e116f35b…`), 51 | 28,501 (`826b15b8…`), 20 | 134,469 (`4e532146…`), 52 |

What each leaves out at bc7f892d5 that it carries without the flag (each module's bytes in that
output); 4fc1107c6 carries the same set, and lacks only `contract/src/lease.ts`, which the
head carries in all four:

- the install, 5 (16,203 bytes): `contract/src/refusal.ts` (14,363), `limits.ts` (870),
  `ids.ts` (669), `text.ts` (222), `sources/src/schema.ts` (79);
- the runner, 5 (1,253): `contract/src/routing-mac.ts` (408), `capabilities.ts` (334),
  `placement.ts` (218), `envelope.ts` (188), `can.ts` (105); the rest of its 111,220 bytes is
  the hook program it carries as a string (`TA_HOOK_PROGRAM`), 105,968 bytes shorter;
- the probes, 4 (1,065): `routing-mac.ts`, `capabilities.ts`, `placement.ts`, `can.ts`;
- the hooks, 32 (104,887): 20 scripts (32,802: `contract/src/refusal.ts`, `api-rules.ts`,
  `device.ts`, `egress-scope.ts`, `control.ts`, `run-events.ts`, `sandbox.ts`,
  `model-record.ts`, `capabilities.ts`, `acts.ts`, `socket-shape.ts`, `placement.ts`,
  `routing-mac.ts`, `envelope.ts`, `can.ts`; `sources/src/check.ts`, `run-env.ts`,
  `records.ts`, `catalog.ts`, `schema.ts`) and the 12 source records `sources/src/records.ts`
  reads (72,085: `claude-code.json`, `codex.json`, `gemini.json`, `pi.json` and 8 more).

Each difference in bytes is the modules' sections plus their `// <path>` lines. Reconciled with
the research's flag-off count (36598e4d6: the hooks 20 modules, 32,958 bytes; the runner 5,
1,248; the install 5, 16,198): that count took scripts alone, so it left out the hooks' 12
records; its scripts are these, to a few bytes.

Withdrawn: this table's earlier runner and probes figures at 4fc1107c6 (1,694,315 and
6,744,067). They do not rebuild: `bundle.mjs` at 4fc1107c6 gives 1,382,181 and 6,379,447. Its
other earlier figures do, to the byte and the digest: the install and the hooks at 4fc1107c6,
and all four at 3c6b93cec (28,879, 1,270,838, 6,378,250, 28,501). The two that do not are the
two that carry npm packages (the runner 96, the probes 789; the install and the hooks none),
so that earlier build of the base resolved its packages differently; the script that took it
is gone, so which setting differed is not known. The head's own changes since 3c6b93cec move
the runner by 176 bytes and the probes by 176.

`RECIPE` moves from `1f104491…` to
`2076ea02a335e9ebd051f573c7193cf4bfe752d0e5565280454b8156b5c32fe7`, and the tree's tag from
`s5a015cb6e45fe005` to `s66326cee9b9e04fb`. The base's own recipe (#6153's) was built by
`limits-literals-rest.md`'s build (run 50580121913) and #6165 pins it, so this change's
recipe needs a build of its own (Owed). After
this change an unread `CLIENT_WAIT_MS / 3` in `limits.ts` or `Object.freeze({ a: 1 })` in
`refusal.ts` leaves the tag `s66326cee9b9e04fb`; a 19 s heartbeat makes it `s519c4ec39c28d90e`.

## Mutations

Each applied alone, its test run, then restored from git (the index, or the named commit).

| mutation | result |
|---|---|
| `contract/package.json` without `"sideEffects": false` (at 3c6b93cec) | fails: template "carries what it reads of the contract…" (`limits.ts` case) |
| `limits.ts` re-exports `HEARTBEAT_MS` and `spawn.ts` reads it there (the old path) | fails: template "carries what it reads…" (`limits.ts` case) |
| `spawn.ts` `KILL_GRACE_MS = 20_000`, the lease unread | fails: template "carries what it reads…" (a new heartbeat moves nothing) |
| at 69242b379: the sources' flag `false` again (every file claimed free) | fails: side-effects "marks free its src/ alone…" (`sources/guards/*`, `sources/test/*`, `write-records.ts` marked free) |
| at 69242b379: the contract's flag without `./guards/**` | fails: side-effects "marks free its src/ alone…" (`contract/guards/*` marked free) |
| at 69242b379: the contract with no flag | fails: side-effects (`contract` not flagged) and template "carries what it reads…" (`limits.ts` case) |
| at 69242b379: a `MODULE_STATE` list in `contract/guards/rules.ts` | fails: side-effects (`contract` exempted) |
| at 69242b379: `lease.ts` runs `globalThis.leaseLoaded = true` on import | fails: `ci/guards/module-state.test.ts` (`lease.ts:10`, a statement at load and a global write); the side-effects guard leaves it to that rule |
| at 7244f07ce: `import "./ids.ts";` atop `contract/src/lease.ts` | fails: side-effects "is held by a src/ that imports nothing for its effect alone" (`lease.ts:1`); `module-state.test.ts` passes, the gap review 6167a found |
| at 7244f07ce: `import * as undici from "undici";` atop `sources/src/run-env.ts` | fails: side-effects (`run-env.ts:1`, taken whole from outside a flagged src/) |
| at 7244f07ce: the guard's report of an import that binds nothing removed | fails: side-effects "finds an import for its effect alone…" (`import "./polyfill.ts"` not found) |
| at 36598e4d6, before this round: the four texts built by a call at load | fails: module-state "finds no module-level mutable state…" (`egress-scope.ts:190`, `codemode.ts:183`, `paths.ts:25`, `runs.ts:935`) |
| at 1a6b9e903: a template's spans not read | fails: module-state, 11 cases (`${f()}`, `${K}` of a class, the cross-file read, …) |
| at 1a6b9e903: a computed key not read | fails: module-state, 4 cases (`[f()]()`, `` [`${f()}`] = 1 ``, …) |
| at 1a6b9e903: a class's heritage not read | fails: module-state (`extends mixin()`, `extends Base.Inner`) |
| at 1a6b9e903: decorators passed | fails: module-state, 4 cases (a class's, a member's, a parameter's, a constructor parameter's) |
| at 1a6b9e903: an import from outside `src/` read as a primitive | fails: module-state, 5 cases (the cross-file read, a JSON import without its attribute, …) |
| at 1a6b9e903: a shadowed `Object`, `RegExp` or `Symbol` taken for the built-in | fails: module-state, 3 cases |
| at 1a6b9e903: no hooks | fails: module-state, 6 cases (static `toString`, `[Symbol.toPrimitive]`, a literal's, …) |
| at 1a6b9e903: a literal's getter passed | fails: module-state, 2 cases |
| at 1a6b9e903: a pattern passed | fails: module-state (`const { a } = CONFIG`, `const [a] = LIST`) |
| at 1a6b9e903: `ModuleDeclaration`, `JsxText` or `IndexSignature` dropped from its table | fails: module-state "names every kind…" (each alone) |
| at 1a6b9e903: `!=` no longer read as making primitives | fails: module-state "allows … `A != 2` …" (refused: the tables are default-deny) |
| at 1a6b9e903: `==` read plain | fails: module-state (`A == B2`) |
| at 1a6b9e903: `+=`, `\|\|=`, `??=` read plain | fails: module-state, 3 cases |
| at 1a6b9e903: a JSON import without its attribute read as data | fails: module-state (`` `${x}` `` of `./x.json`) |
| at 1a6b9e903: a source outside `src/` resolved | fails: module-state "reads a name back through its imports…" (`w/lib/x.ts`) |
| at 1a6b9e903: one module's cycle followed | fails: module-state (`` const A = `${B}`; const B = `${A}` ``: the stack overflows) |
| at 1a6b9e903: a member read of JSON data held whole | fails: module-state (`export const O = id.first`) |
| at 1a6b9e903: an unseen computed key's value not read | fails: module-state, 2 cases (`[NAME]` of `` `to${'String'}` ``) |
| at 1a6b9e903: a class's static hook allowed | fails: module-state, 3 cases |
| at 1a6b9e903: a spread of anything | fails: module-state (`...BASE` from a package) |
| at 1a6b9e903: a field read past a spread that lacks it | fails: module-state (`R.k` of `{ k: 'y', ...S }`, `S.k` a function) |
| at 1a6b9e903: an import that binds nothing let be | fails: side-effects "finds an import or export-from for its effect alone…" |
| at 1a6b9e903: an export-from never read | fails: side-effects, the same case (lines 11 to 14) |
| at 1a6b9e903: `export *` read as binding names | fails: side-effects, the same case (lines 13, 14) |
| at 1a6b9e903: an import of types alone read as binding | fails: side-effects, the same case (line 10) |
| at bec9fac09: a default taken by name read as named (`whole ||= false`) | fails: side-effects "finds an import or export-from…" (rows 21 to 26) |
| at bec9fac09: a default taken by name read by its local name (`each.name`) | fails: side-effects, the same case (`{ default as X2 }`, `{ "default" as Y2 }`, …) |
| at bec9fac09: the earlier forEffect mutations again on the new code (an empty import let be, an export-from never read, `export *` read as binding names, the type filter dropped) | fails: side-effects, the same case, each |

## Left, with reasons

- What an included module holds rides with it: `sources/src/run-env.ts`'s `CODE_LOADING_ENV`
  (a frozen list the install does not read) beside the `RUN_BASICS` it does, and `lease.ts`
  itself. A change to the code-loading list moves the image. Splitting `run-env.ts` by what
  one bundle reads would tie the sources' module layout to the image's install, a needless
  link; the list changes seldom. Decided to keep it.
- `contract/guards/handed.test.ts` "every reference to a method in SENDS…" timed out once in
  the whole contract run on the shared host (28 s against 18 s), and passed alone in 4.6 s:
  load, not this change, which touches no file it reads but `limits.ts`' imports. At
  1a6b9e903 it timed out the same way (20 s, load average 11) and passed alone again.

## Owed

- [x] ~~Its image built and pinned: the install's bundle moves, so `RECIPE` moves (to
  `2076ea02…`).
  `limits-literals-rest.md`'s build (run 50580121913) built the recipe before this change, and #6165
  pins that one, so this change needs its own build on `main` once it merges, or the build of a
  later recipe change on `main`, which takes its tag; then its `passed-json` artifact, the pin in
  `sandbox/wrangler.jsonc`, the forward change in `deploy/platform.json` and `template-pin.md`'s
  section for it (`land/template-pin-image-limits-link`).~~ Done by the later recipe's build:
  run 52011888511 on main aee3cf818, with #6169 on it too, built
  `tinyassets-sandbox:s164a77ef7646403d`, pinned in `template-pin.md`'s "The pin to
  s164a77ef7646403d" (`land/template-pin-limits-literals-sandbox`).
