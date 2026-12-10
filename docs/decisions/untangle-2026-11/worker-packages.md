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
  subpath); each path of a layer's own `may` that none of its files lands on; each key of
  `also` that is no Worker; and each package or path an `also` entry names that none of that
  Worker's files imports, or that its layer already allows them (review 6278322941, threads
  4871115867 and 4871115896). A `{a,b}` path is held per alternative; a `!` path allows
  nothing, so it is held to nothing.
- **The shared lists are not held.** A layer's own `may` is held but for each whole run of
  `CONTRACT`, `SOURCES`, `NOT_TESTS` or `TESTS_MAY` in it (`layers.ts`'s `SHARED`), as a
  spread writes one: each is shared by many layers and names more than any one of them
  imports, by design. A spread keeps no identity, so its origin is read as the whole list in
  order; an entry written out alone is held even where it matches one of a shared list's
  (the ci kit's and the ci guards' `platform/ci/**`, the tools' `platform/<ws>/**`; review
  6278499653, thread 4871259526). Every other entry is one layer's own choice and can drift
  wide as `also` could.
- **Each layer to its own files.** A layer's entries are held to the files it holds: a test
  layer that `inherits` them uses none of them (thread 4871259540). What only a layer's tests
  import is its tests' own entry: the importer's `platform/deploy/facts.ts`, which only its
  guards import, is now "the importer's guards"' own, a layer split from "a workspace's
  guards" as the desktop's tests are from "a workspace's tests".
- **Few files.** Only the whole tree can show an allowance unused, so the whole-tree test
  reads `unused` and the cases that hold a few files against the real table read the other
  fields alone; the cases for `unused` bring a table of their own, and hold every file their
  imports land on.
- **Found on the tree**, each deleted:
  - the source records' `node:crypto`;
  - the owner app's pages' `platform/doors/app/**` (they import one another by the path the
    doors serve them at);
  - the sandbox's build's `platform/sandbox/build/**`;
  - the deploy kit's `platform/<worker>/*.json`;
  - the importer's `platform/ci/paths.ts`, and its `platform/deploy/facts.ts` (moved to its
    guards, above);
  - the wrangler module's `platform/ci/wrangler.ts` and `platform/contract/src/refusal.ts`
    (of `{paths,wrangler}` and `{checks,refusal}`);
  - the repository's scripts' `scripts/**`.
