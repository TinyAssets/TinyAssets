# loads-workspace-named as built (2026-12-20)

`untangle/loads-workspace-named`, owed by #6181 (`postmaster-isolation-files.md`, decision 4
and its Owed line): `relativeLoads` (`platform/ci/kit/imports.ts`), the reader behind the
exits guard's "reads every module that ends by `exitDrained`", the model-calls guard's
`reachesCalls` and the cutover's dry run (`ci/dry-run.ts`), read relative specifiers alone.
A module loaded by its workspace's package (`@tinyassets/sandbox/runner/core/exit.ts`, which
npm links and the bundler resolves) was invisible to all three, while the layer table holds
the same import as the path it lands on (`pathOf` → `workspaceNamed`). Read at main
dbf2e9454, with #6181's head 75e8fcff3 (open, draft).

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
- **The one resolution there is.** `pathOf` (the layer table's) already turns a specifier into
  a path from the repository root: a relative one by `landing` (the bundler's tries, by the
  caller's `has`), one naming a workspace by `workspaceNamed`. `relativeLoads` called
  `landing` alone, with the caller's own keys as its `from`, which worked from either root
  only because a relative specifier is root-blind.
- **`pathOf` read `.` and `..` as packages**: it took `./` and `../` alone as relative, so
  `import x from ".."` (a folder's index, relative in Node and TypeScript) was a package to
  the layer table and would have been dropped by the new reader. No source writes one today.
- **No load names a workspace by its package today.** Over every tracked file, `pathLoads`
  finds no file with more loads than relative specifiers (a probe at dbf2e9454); the only
  `@tinyassets/...` specifiers are the ci isolation guard's fixture strings. So no guard's
  answer on the tree changes, and no existing violation surfaced.
- **#6181's side.** It reads package-named specifiers in the closure walk (`pathImports`,
  `resolved`, which keys from `platform/` by `posix.relative("platform", named)`), and leaves
  `relativeLoads`, `pathOf` and `landing` as main has them. This change touches none of its
  lines, so the two merge in either order (`git merge-tree` with its head: no conflict), and
  neither depends on the other; the merged tree leaves one helper dead (Owed).

## Decisions

1. **One reader, `pathLoads(from, source, has, root)`**, in place of `relativeLoads`: every
   specifier `specifiers` reads (imports, re-exports, type imports by path, `import()` and
   `require()` of a literal, `/// <reference path>`) that `pathOf` lands, where it lands. The
   one resolution stays `pathOf`, from the repository root; `root` is the folder the caller
   keys from (`""` or `"platform"`), and the reader alone moves `from`, `has`'s questions and
   its answers between the caller's keys and the root. Each caller states its own: the exits
   guard and the dry run `""`, the model-calls guard `"platform"`. Not a conversion per
   caller, and not a second root guessed from `has`.
2. **`pathOf` reads `.` and `..` as relative** (`/^\.\.?(?:\/|$)/`), as Node does, so the
   layer table and the reader hold `import ".."` as the folder's index, not a package.
3. **The exits guard's check is a function** (`drainers`, `unread`), so its new fixture runs
   the same check as the tree's test.
4. **The name is `pathLoads`**: it reads more than relative loads, as #6181's `pathImports`.

## Mutations

Each run once on the built tree with `npx vitest run` on the ci isolation, exits and
model-calls guards, and restored (`/home/user/ta-work/loads-workspace-named/mutate.py` and
`mutations.log` on the build host):

| Mutation | Result |
|---|---|
| `pathLoads` reads relative specifiers alone (as `relativeLoads` did) | ci isolation: "land each path, a workspace's package's too, in the keys each caller holds"; exits: "sees a module that loads `exitDrained` by a path, its workspace's package's too"; model-calls: "finds a call on a receiver it cannot resolve where the module reaches pi-ai by a path, its workspace's package's too, and only there" |
| `pathLoads` ignores `root` (keys from the repository root) | ci isolation's case; model-calls' case |
| `pathOf` reads `.` and `..` as packages, as on main | ci isolation's case |
| the model-calls guard passes `root` `""` | model-calls' case |
| the exits guard passes `root` `"platform"` | exits' case |

The dry run's call (`root` `""`, `has` the tracked files) is the ci isolation case's first
half; its `dryRun` takes `loads` injected, which `cutover.test.ts` already covers.

## Owed

- [ ] Whichever of #6181 and `untangle/loads-workspace-named` lands second: delete
  `relativeImports` (`ci/kit/imports.ts`). The two merge without a conflict, but #6181's
  walk reads `pathImports` and this change's reader `specifiers`, so the merged tree leaves
  it with no caller, which neither `tsc` nor a guard reports.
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
