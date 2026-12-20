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
6. **Chosen: the contract's and the sources' packages declare their modules free of side
   effects (`"sideEffects": false`), and the lease's two limits are a module of their own.**
   A bundler then leaves out a module whose exports nothing reads (`text.ts`, `refusal.ts`,
   `ids.ts`, `limits.ts` once nothing reads it), and keeps an included module's statements as
   before. The install's one limit, `HEARTBEAT_MS`, comes from `contract/src/lease.ts` with
   `LEASE_TTL_S`, the lease's life that it renews (the two change together: the heartbeat
   is "well inside the lease's TTL"), so no other limit rides along. Measured on a prototype:
   the install's bytes no longer move with either addition above, and do with a new heartbeat.
   Costs: every reader of the two (13 sources, 5 tests and helpers) imports them from `lease.ts`; every
   bundle of the contract (the runner's, the probes', the hooks', the Workers' through wrangler)
   may leave out modules nothing reads, the same behaviour since none does anything on import
   (no top-level statement but imports, exports and declarations in either `src/` at
   4fc1107c6), held by a guard (`ci/guards/side-effects.test.ts`) so a module that does
   something on import fails rather than being left out unseen. The install's own bytes move
   once (the recipe and the pin with them), and the pair moves as with any runner change.
   Checked against the owed line: a limit added to `limits.ts` that the install never reads
   leaves the recipe and its pin alone; one it reads (the lease's) moves them.
