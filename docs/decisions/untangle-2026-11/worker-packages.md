# worker-packages as built (2026-12-10)

`untangle/worker-packages` (#6024): the optional nit of review 6276643532 on #6020 (thread
4869777805), built as its own PR (Fact 17). In `platform/ci/kit/layers.ts`, "a Worker's
source" held one `packages` list for every Worker, so any Worker could import a package only
another bundles, and wrangler would bundle it in unseen: `doors/src/` could import
`@earendil-works/pi-ai/models`, or `files/src/` `agents/lifecycle`.

## What it does

- **The shape.** `Layer.also`'s entry for a Worker is a `WorkerAlso`: `may`, the paths it
  held before, and `packages`. One place per Worker holds all it may import beyond its
  layer. The checker (`ci/kit/imports.ts`) reads both through one helper (`alsoOf`), so the
  path and package checks agree on which Worker a file is.
- **The lists.** From the checker run over the tree with every list emptied, then checked
  against a grep of `import`, `import(` and `require(` in each Worker's non-test source.
  No package is shared by all six (doors imports no `cloudflare:workers`), so the layer's own
  `packages` is empty and each Worker's is in `also`:
  - codemode: `@earendil-works/pi-codemode`, `cloudflare:workers`;
  - doors: `@cloudflare/workers-oauth-provider`, `@modelcontextprotocol/server`,
    `node:crypto`;
  - files: `cloudflare:workers`;
  - gateway: `@earendil-works/pi-ai`, `cloudflare:workers`;
  - owner: `@earendil-works/pi-ai`, `@earendil-works/pi-codemode`, `agents`,
    `cloudflare:workers`, `node:buffer`, `node:crypto`;
  - sandbox: `cloudflare:workers`.
- **The tests.** `ci/guards/isolation.test.ts` refuses both of the nit's examples, and allows
  a Worker's own (`gateway` `@earendil-works/pi-ai/models`, `owner` `agents/lifecycle`).

## Untangle

- Fixed, a needless link: every Worker's allowed packages changed whenever any Worker's did.
- Kept: names with their subpaths, as every layer's list holds them.
- A Worker added without an entry in `also` may import no package until it gets one.
- Fact 17 retro-check: of the five open PRs, one touches a Worker's source and adds no
  package import there; the whole-tree check holds main's.
- Added: none of the four kinds.

## Exact lists

`untangle/worker-packages-exact`: the optional nit of review 6277532192 on #6024 (thread
4870481980). The lists could only be too narrow: a package a Worker stopped importing, or an
`also` key for a Worker removed or renamed, stayed and still allowed what it named.

- **The check.** `layerProblems` reports `unused` beside `unplaced`, the table's own error,
  never owed: each package a layer lists that none of its files imports (the name or a
  subpath), each key of `also` that is no Worker, and each package or path an `also` entry
  names that none of that Worker's files imports. A `{a,b}` path is held per alternative; a
  `!` path allows nothing, so it is held to nothing.
- **Few files.** Only the whole tree can show an allowance unused, so the whole-tree test
  reads `unused` and the cases that hold a few files against the real table read the other
  fields alone; the cases for `unused` bring a table of their own.
- **Found on the tree.** One stale name, deleted: the source records' `node:crypto`.
