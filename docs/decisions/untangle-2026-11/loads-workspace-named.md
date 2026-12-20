# loads-workspace-named as built (2026-12-20)

`untangle/loads-workspace-named`, owed by #6181 (`postmaster-isolation-files.md`, decision 4
and its Owed line): `relativeLoads` (`platform/ci/kit/imports.ts`), the reader behind the
exits guard's "reads every module that ends by `exitDrained`", the model-calls guard's
`reachesCalls` and the cutover's dry run (`ci/dry-run.ts`), read relative specifiers alone.
A module loaded by its workspace's package (`@tinyassets/sandbox/runner/core/exit.ts`, which
npm links and the bundler resolves) was invisible to all three, while the layer table's edge
check holds the same import as the path it lands on (`pathOf` → `workspaceNamed`). Read at
main dbf2e9454, with #6181's head 75e8fcff3 (open, draft). Review 6184 found the layer
table's own name check (`nameViolations`) no better: it kept a copy of the old relative test
and its own `landing`, so it, too, never checked the names taken by a package-named import,
and disagreed with the edge check on `.`.

## Research (Fact 14)

- **Each caller and its keys.**
  - The exits guard reads `treeFiles(["platform"])`: keys from the repository root, its
    target `DRAINED_EXIT` (`platform/sandbox/runner/core/exit.ts`) too.
  - The dry run's `loads` reads `git ls-files`: keys from the repository root; `dryRun`'s
    `kept` walk compares them to the manifest's `gone`, also from the root.
  - The model-calls guard's `reachesCalls` reads `sources()`: every Worker's bundle and the
    `OUTSIDE` folders' closure, keyed from `platform/`, as the whole kit (`walk`, `closure`)
    keys.
  So a load that lands at `platform/contract/src/x.ts` (from the root, as `workspaceNamed`
  returns it) is `contract/src/x.ts` to the model-calls guard.
- **The one resolution there is.** `pathOf` (the layer table's edge check) already turns a
  specifier into a path from the repository root: a relative one by `landing` (the bundler's
  tries, by the caller's `has`), one naming a workspace by `workspaceNamed`. `relativeLoads`
  called `landing` alone, with the caller's own keys as its `from`, which worked from either
  root only because a relative specifier is root-blind.
- **Two more copies of it** (review 6184). The name check's `limited` tested `./` and `../`
  itself and called `landing`, so `import { B } from "@tinyassets/sandbox/runner/protocol.ts"`
  passed every name the layer limits (pre-existing), and, once `pathOf` read `.`, an
  `import { B } from "."` landing on a limited module passed the name check while the edge
  check landed it. And `workspaceNamed` landed a package-named specifier against the disk,
  never the caller's `has`, so a module the caller holds but the disk does not (a fixture's)
  landed by `./probe-x` and not by `@tinyassets/ci/probe-x`.
- **`pathOf` read `.` and `..` as packages**: it took `./` and `../` alone as relative, so
  `import x from ".."` (a folder's index, relative in Node and TypeScript) was a package to
  the layer table and would have been dropped by the new reader. No source writes one today.
- **`.`, `..` and a trailing `/` name a folder alone** (review 6184a): Node's CommonJS reads
  them as ending in a slash and tries only the folder's index, ESM tries no extension, and
  TypeScript adds the separator for the same reason (`normalizePathForCJSResolution`).
  `landing` tried `<folder>.ts` first, so where both `x.ts` and `x/index.ts` exist, `.` from
  `x/a.ts` landed on `x.ts` and the module Node loads was never checked.
- **Other copies of the relative test** (review 6184a): `packagesOf` and `specifiers`'
  `/// <reference types>` filter each tested `startsWith(".")`, which disagrees with Node on
  a specifier such as `.x`.
- **No load names a workspace by its package today.** Over every tracked file, `pathLoads`
  finds no file with more loads than relative specifiers (a probe at dbf2e9454); the only
  `@tinyassets/...` specifiers are the ci isolation guard's fixture strings. So no guard's
  answer on the tree changes, and no existing violation surfaced.
- **#6181's side.** It reads package-named specifiers in the closure walk (`pathImports`,
  `resolved`, which keys from `platform/` by `posix.relative("platform", named)`), and leaves
  `relativeLoads`, `pathOf` and `landing` as main has them. This change touches none of its
  lines, so the two merge without a conflict (`git merge-tree` with its head), and neither
  depends on the other. The merged tree leaves one helper dead, and, since decision 4, calls
  `workspaceNamed` with one argument in #6181's `resolved` and `pathImports`, which `tsc`
  refuses (Owed): the merge queue tests the merged tree, so neither lands broken.

## Decisions

1. **One reader, `pathLoads(from, source, has, root)`**, in place of `relativeLoads`: every
   specifier `specifiers` reads (imports, re-exports, type imports by path, `import()` and
   `require()` of a literal, `/// <reference path>`) that `pathOf` lands, where it lands. The
   one resolution stays `pathOf`, from the repository root; `root` is the folder the caller
   keys from (`""` or `"platform"`), and the reader alone moves `from`, `has`'s questions and
   its answers between the caller's keys and the root. Each caller states its own: the exits
   guard and the dry run `""`, the model-calls guard `"platform"`. Not a conversion per
   caller, and not a second root guessed from `has`.
2. **One relative test, `isRelative`** (`/^\.\.?(?:\/|$)/`, as Node reads one): `pathOf`,
   `packagesOf` and `specifiers`' reference filter read it, so the layer table and the reader
   hold `import ".."` as a path, not a package. **`landing` lands a specifier that names a
   folder alone (`FOLDER`: `.`, `..`, `../..`, `./x/`, and a package-named one ending so) on
   the folder's index and nothing else**, never on a file beside it of the folder's name, as
   Node does (review 6184a). The closure walk's `relativeImports` keeps its own test until it
   goes (Owed).
3. **Every reader lands through `pathOf`** (review 6184): the name check's `limited` is gone,
   and it takes the module `pathOf` lands, the edge check's own, so one relative test and one
   resolution serve the edge check, the name check and `pathLoads`. A package-named import of
   a limited module is name-checked.
4. **`workspaceNamed` lands by the caller's `has`**, as a relative specifier does, so a load
   lands the same way however it is written. Sound for each caller: the layer table's `has`
   is its files or the disk, a superset of the disk it read before; the exits guard's and the
   dry run's are the tracked files; the model-calls guard's is the modules it reads, and a
   load landing outside them was never walked, as a relative one.
5. **The exits guard's check is a function** (`drainers`, `unread`), so its new fixture runs
   the same check as the tree's test.
6. **The name is `pathLoads`**: it reads more than relative loads, as #6181's `pathImports`.

## Mutations

Each run once on the built tree with `npx vitest run` on the ci isolation, exits and
model-calls guards, and restored (`/home/user/ta-work/loads-workspace-named/mutate.py` and
`mutations.log` on the build host):

| Mutation | Result |
|---|---|
| `pathLoads` reads relative specifiers alone (as `relativeLoads` did) | ci isolation: "land each path, a workspace's package's too, by the caller's files, in its keys"; exits: "sees a module that loads `exitDrained` by a path, its workspace's package's too"; model-calls: "finds a call on a receiver it cannot resolve where the module reaches pi-ai by a path, its workspace's package's too, and only there" |
| `pathLoads` ignores `root` (keys from the repository root) | ci isolation's case; model-calls' case |
| `isRelative` reads `.` and `..` as packages, as on main | ci isolation's loads case; ci isolation: "checks the names taken of a limited module wherever its import lands it: a folder's index by `.` or `../`, never the file beside it, and by its workspace's package" |
| `landing` tries a folder's sibling file for `.`, `..` and `./x/`, as before (review 6184a) | the loads case; the names case |
| the model-calls guard passes `root` `""` | model-calls' case |
| the exits guard passes `root` `"platform"` | exits' case |
| the name check lands `./` and `../` alone, by its own `landing` (as on main; review 6184) | the names case |
| `workspaceNamed` lands by the disk, not the caller's `has` (as on main; review 6184) | ci isolation's loads case |

The dry run's call (`root` `""`, `has` the tracked files) is the ci isolation case's first
half; its `dryRun` takes `loads` injected, which `cutover.test.ts` already covers.

## Owed

- [ ] Whichever of #6181 and `untangle/loads-workspace-named` lands second: delete
  `relativeImports` (`ci/kit/imports.ts`), and give #6181's `resolved` and `pathImports`
  their `has` for `workspaceNamed` (decision 4). The two merge without a conflict, but
  #6181's walk reads `pathImports` and this change's reader `specifiers`, so the merged tree
  leaves `relativeImports` with no caller, which neither `tsc` nor a guard reports.
- [ ] `untangle/walk-path-loads`, once #6181 is on main: the closure walk (`walk`) reads its
  edges through `pathLoads` (`root` `"platform"`, `has` by `all` or disk), so the walk's own
  extension tries (`SCRIPTS`, `/index.ts`) and `resolved`'s package-named conversion stop
  being second copies of `landing` and `pathOf`; the model-calls guard's header and
  `sources()` say "reach by relative specifiers", which #6181's walk makes stale.

## Sources

- `platform/ci/kit/imports.ts` (`specifiers`, `pathOf`, `landing`, `workspaceNamed`,
  `walk`, `resolved`), `platform/ci/guards/exits.test.ts`,
  `platform/ci/guards/model-calls.test.ts` (`sources`, `reachesCalls`, `modelCalls`),
  `platform/ci/dry-run.ts`, `platform/ci/kit/cutover.ts` (`dryRun`), read at dbf2e9454.
- #6181's head 75e8fcff3: `postmaster-isolation-files.md` decision 4 and Owed, and its
  `ci/kit/imports.ts` diff.
