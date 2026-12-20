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
   no `src/` module does anything on import: the module-state rule already refuses every
   statement that runs at load in every `src/` (`ci/kit/module-state.ts`), and exempts
   nothing of these two; it lets every import be, so the side-effects guard refuses in a
   flagged `src/` an import there for its effect alone (review 6167a, 1). The install's own
   bytes move once (the recipe and the pin with them), and the pair moves as with any runner
   change.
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

## Problems found (untangle step 2), with the fix above each

- **The contract's and the sources' packages say their `src/` modules do nothing on import**
  (`sideEffects`, every other file named as having effects): the module-state rule holds
  their statements, and `ci/guards/side-effects.test.ts` their imports (none for its effect
  alone) and the flag's reach to `src/`.
  - The install carried `refusal.ts`'s whole table, `text.ts`'s and `ids.ts`'s `RegExp`s and
    `schema.ts`'s `VENDOR_KEYS`, none read: a new refusal code moved the image.
  - `engines.ts` said the image's tag follows the install's code and its records alone, and
    `template.test.ts` held that for the records only; nothing held it for the contract.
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
  such workspace's `src/` scripts and no other script of it; and no import in a flagged `src/`
  is there for its effect alone (one that binds nothing, or a whole module from outside the
  flagged `src/`s, but a JSON module or a Node built-in).
- `platform/sandbox/guards/template.test.ts`: the install's bundle carries what it reads of
  the contract and nothing else of a module its imports reach (an unread arithmetic limit in
  `limits.ts` and an unread frozen table in `refusal.ts` leave its bytes as they were; a new
  heartbeat moves them), checked on the install's bytes, which the tag and the recipe take
  whole (the case beside it holds that a change to the install moves the tag); `RECIPE`
  moves.

### What moved, at 4fc1107c6 and at 3c6b93cec

| bundle | bytes before | bytes after |
|---|---|---|
| the install (`install-engines.mjs`, in the image) | 45,148 (`80901b2d…`) | 28,879 (`a6c49693…`) |
| the runner (the pair) | 1,694,315 (`cb672457…`) | 1,270,838 (`5634fae9…`) |
| the probes (the pair) | 6,744,067 (`8d22950b…`) | 6,378,250 (`e10b21e3…`) |
| the hooks (in the runner) | 134,619 (`e116f35b…`) | 28,501 (`826b15b8…`) |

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

## Left, with reasons

- What an included module holds rides with it: `sources/src/run-env.ts`'s `CODE_LOADING_ENV`
  (a frozen list the install does not read) beside the `RUN_BASICS` it does, and `lease.ts`
  itself. A change to the code-loading list moves the image. Splitting `run-env.ts` by what
  one bundle reads would tie the sources' module layout to the image's install, a needless
  link; the list changes seldom. Decided to keep it.
- `contract/guards/handed.test.ts` "every reference to a method in SENDS…" timed out once in
  the whole contract run on the shared host (28 s against 18 s), and passed alone in 4.6 s:
  load, not this change, which touches no file it reads but `limits.ts`' imports.

## Owed

- [ ] Its image built and pinned: the install's bundle moves, so `RECIPE` moves (to `2076ea02…`).
  `limits-literals-rest.md`'s build (run 50580121913) built the recipe before this change, and #6165
  pins that one, so this change needs its own build on `main` once it merges, or the build of a
  later recipe change on `main`, which takes its tag; then its `passed-json` artifact, the pin in
  `sandbox/wrangler.jsonc`, the forward change in `deploy/platform.json` and `template-pin.md`'s
  section for it (`land/template-pin-image-limits-link`).
