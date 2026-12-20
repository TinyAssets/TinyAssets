# loads-workspace-named as built (2026-12-20)

`untangle/loads-workspace-named`, owed by #6181 (`postmaster-isolation-files.md`, decision 4
and its Owed line): `relativeLoads` (`platform/ci/kit/imports.ts`), the reader behind the
exits guard's "reads every module that ends by `exitDrained`", the model-calls guard's
`reachesCalls` and the cutover's dry run (`ci/dry-run.ts`), read relative specifiers alone.
A module loaded by its workspace's package (`@tinyassets/sandbox/runner/core/exit.ts`, which
npm links and the bundler resolves) was invisible to all three, while the layer table's edge
check holds the same import as the path it lands on. Read at main dbf2e9454, with #6181's
head 75e8fcff3 (open). Three reviews (6184, 6184a, 6184b) then each found a new hole in the
kit's own hand-written resolution (`landing`): a name check with its own copy, a folder's
sibling file, a folder's `package.json` `main`. So the resolution was researched again, as
its own step, and replaced (decision 2).

## Research (Fact 14)

- **Each caller and its keys.**
  - The exits guard reads `treeFiles(["platform"])`: keys from the repository root, its
    target `DRAINED_EXIT` (`platform/sandbox/runner/core/exit.ts`) too.
  - The dry run's `loads` reads `git ls-files`: keys from the repository root; `dryRun`'s
    `kept` walk compares them to the manifest's `gone`, also from the root.
  - The model-calls guard's `reachesCalls` reads `sources()`: every Worker's bundle and the
    `OUTSIDE` folders' closure, keyed from `platform/`, as the whole kit (`walk`, `closure`)
    keys. So a load that lands at `platform/contract/src/x.ts` is `contract/src/x.ts` there.
  - The release-signing guard's `loaded` reads the files under `platform/`, keyed from there.
- **The hand-written resolution, and its holes.** `pathOf` (the layer table's edge check)
  turned a relative specifier into a path by `landing` (its own extension tries, by the
  caller's `has`) and a package-named one by `workspaceNamed`. `relativeLoads` called
  `landing` alone. Each review found what it missed:
  - the name check's `limited` kept its own `./`/`../` test and `landing`, so a package-named
    import of a limited module passed every name (pre-existing), and `.` disagreed with the
    edge check (review 6184);
  - `workspaceNamed` landed by the disk, never the caller's `has` (review 6184);
  - `.`, `..` and a trailing `/` name a folder alone: Node's CommonJS tries only the
    folder, ESM no extension, TypeScript adds the separator (`normalizePathForCJSResolution`);
    `landing` tried `<folder>.ts` first, so `.` from `x/a.ts` landed on `x.ts`, not the
    `x/index.ts` Node loads (review 6184a);
  - a folder is first its `package.json`'s `main` (Node's LOAD_AS_DIRECTORY, TypeScript's
    `types`/`main`, esbuild): `platform/desktop/package.json` has `"main": "app/main.ts"` and
    no index, so `import "@tinyassets/desktop"` and `import ".."` from `desktop/app/x.ts`
    landed on the folder, which no reader read, silently (review 6184b);
  - and a load that landed nowhere was returned as the unresolved path, not refused.
- **TypeScript's own resolver** (`ts.resolveModuleName`), probed in this worktree with the
  tree's options (`platform/tsconfig.json`: `moduleResolution` `bundler`) and a
  `ModuleResolutionHost` on a caller's `has`:
  - lands `./probe-x` on an overlay-only `probe-x.ts`, `.` and `../` on a folder's
    `index.ts` with a sibling `x.ts` present, `..` from `desktop/app/x.ts` and
    `@tinyassets/desktop` on `app/main.ts`, `.../ids` and `.../ids.js` on `ids.ts`,
    `./node.mjs` and `../contract/services.json` (with `allowJs`, `resolveJsonModule`);
  - leaves a missing file unresolved, so "lands on no file" is its answer, not a guess;
  - reaches a workspace by its package either through npm's link (`node_modules`, then
    `realpath`: the disk alone answers, so a caller's overlay is never asked) or through
    `paths` mapping each workspace's name to its folder: then the caller's `has` answers,
    as for a relative load. No workspace has `exports`, which `paths` would bypass;
  - leaves a Worker's build output (`../dist/runner.mjs`, which the sandbox's build writes
    and its config imports as data) unresolved until it is built;
  - costs about 0.03 ms a resolution; the layer table over the tree's 809 scripts ran in
    1.4 to 3.4 s with it and 1.2 to 2.8 s with `landing` on this host, within its noise.
  Decision 2 takes it.
- **Other copies of the relative test** (review 6184a): `packagesOf` and `specifiers`'
  `/// <reference types>` filter each tested `startsWith(".")`, which disagrees with Node on
  a specifier such as `.x`, and so did the closure walk's (#6181's `pathImports` and
  `relativeImports`, review 6184c). `parted` dropped a computed specifier (`await import(name)`)
  silently, and `loadsOf` with it (review 6184b).
- **No load names a workspace by its package today.** Over every tracked file, the reader
  finds no file with more loads than relative specifiers (a probe at dbf2e9454); the only
  `@tinyassets/...` specifiers are fixture strings. So no guard's answer on the tree changes,
  and no existing violation surfaced.
- **Two more readers, outside the kit.** The release-signing guard's `loaded` walked the
  desktop release's checker, builder, verifier and signer by its own regex and
  `startsWith(".")` test. A package-named load went into its `packages`, where the checker's
  and the signer's `every(node:)` refused it loudly, and `.` threw (EISDIR). The gap was the
  walks read only by `toContain` or as file lists: the builder's, the verifier's, and the
  package check's `loaded(script).files`, where a package-named load's files were missing.
  The limits guard's `Modules#resolve` (`ci/guards/limits.test.ts`) follows a constant's
  import by its own `startsWith(".")` test and tries, so a constant imported by its
  workspace's package is not followed (Owed: #6183 and #6185 hold that file).
- **#6181's side.** It reads package-named specifiers in the closure walk (`pathImports`,
  `resolved`, by `workspaceNamed`), and leaves `relativeLoads`, `pathOf` and `landing` as
  main has them. This change touches none of its lines, so the two merge without a conflict,
  and neither depends on the other; the merged tree needs the fixes owed below, which `tsc`
  refuses it without (`workspaceNamed` is gone), so the merge queue lands neither broken.

## Decisions

1. **One reader, `loadsOf(from, source, has, root)`**, in place of `relativeLoads`: every
   specifier `specifiers` reads (imports, re-exports, type imports, `import()` and
   `require()` of a literal, `/// <reference path>`), split as the layer table splits them
   (`parted`): the paths `pathOf` lands, the packages named, and `<computed in <file>>` for
   a file that computes one, as `packagesOf` names it. `root` is the folder the caller keys
   from (`""` or `"platform"`), and the reader alone moves `from`, `has`'s questions and its
   answers between the caller's keys and the root: the exits guard and the dry run `""`, the
   model-calls and release-signing guards `"platform"`.
2. **`pathOf` resolves by TypeScript's own resolver**, the tool that typechecks this tree,
   with `platform/tsconfig.json`'s options, `allowJs`, and each workspace's package name
   mapped to its folder (`paths`, `resolving`), over a host whose files are the caller's
   `has`, the Workers' build outputs (`isBuilt`) and each folder's `package.json` on disk
   (as the bundler reads it). Extensions, a `.js` written for `.ts`, a folder's `main` or
   `types`, then its index, and `.`/`..` as folders, are all its rules, none of ours:
   `landing`, `FOLDER`, the extension tries and `workspaceNamed`'s landing are gone. What
   names a path is one test each: `isRelative` (`/^\.\.?(?:\/|$)/`, which `packagesOf`,
   the reference filter and the closure walk's `pathImports` read too) or `isWorkspaceNamed`;
   any other is a package. A workspace with `exports` fails (`packageNames`, the pure part of
   `workspacePackages`, so a fixture `package.json` checks it), since `paths` would not read
   it.
3. **A path that lands on no file is refused by every reader.** `pathOf` returns undefined
   for it: the edge check reports `<from> imports <specifier>, which lands on no file`,
   `loadsOf` throws, and the name check checks only what lands. Workflow fixtures whose
   inline import named no file now say so.
4. **A Worker's build output lands where it names** (`isBuilt`): each Worker config's
   `rules` `Data` globs (the sandbox's `dist/runner.mjs`), which its build writes before
   wrangler bundles it, so `sandbox/src/runner-bytes.ts`' import is one load, built or not.
5. **Every reader lands through `pathOf`** (review 6184): the name check takes the module
   `pathOf` lands, the edge check's own, so a package-named import of a limited module, and
   one by `.`, is name-checked.
6. **The exits guard's check is a function** (`drainers`, `unread`), so its fixture runs the
   tree's check.
7. **The release-signing guard's `loaded` walks through `loadsOf`** (`root` `"platform"`,
   `has` by the files it is given, the files under `platform/` read once, `tree()`), and its
   regex is gone. A computed load fails it (no walk can follow one), as does a load of a file
   it does not hold.
8. **The closure walk lands a package-named specifier through `pathOf`** (after #6181
   merged): `pathImports` takes a path by `isRelative` or `isWorkspaceNamed`, `resolved`
   lands a package-named one by `pathOf` over the caller's `has` (the walk's files or disk,
   the ban's disk), the walk refuses one that lands on no file, and `relativeImports`, with
   no caller, is gone. The ban reads only files the walk reached, and a load that lands on
   no file on disk is no module it bans, each of which is a file (`unreachedProblems`). A
   relative one is still joined as text and tried by the walk's own extensions (owed:
   `untangle/walk-path-loads`).

## Mutations

Each run once on the built tree with `npx vitest run` on the ci isolation, exits,
model-calls and release-signing guards, and restored
(`/home/user/ta-work/loads-workspace-named/mutate.py` and `mutations.log` on the build host;
the last five rows, the postmaster and gateway isolation guards too, by `mutate-merge.py`).
"Loads", "main", "refuse", "names" and "release" are the ci isolation guard's "land each
path, a workspace's package's too, by the caller's files, in its keys", "land a folder on its
package.json's main: by its workspace's package, and by `..`", "refuse a load that lands on
no file the caller holds", "checks the names taken of a limited module wherever its import
lands it: …" and the release-signing guard's "follows the checker's load of the desktop's
build by its workspace's package, a folder's load to its index alone, and refuses a computed
one"; "exits" and "model-calls" are those guards' package-named cases.

| Mutation | Result |
|---|---|
| `loadsOf` reads no specifier naming a workspace by its package (as `relativeLoads` did) | loads, main, refuse, release, exits, model-calls |
| `loadsOf` ignores `root` | loads, release, model-calls |
| `isRelative` reads `.` and `..` as packages, as on main | names, loads, main |
| the resolver reads no folder's `package.json` (no `main`; review 6184b) | main |
| the resolver asks the disk, not the caller's `has` | names, loads, release |
| no workspace's name mapped to its folder (no `paths`) | names, loads, main, release, model-calls, exits |
| a Worker's build output is no file until built | exits: "reads every module that ends by `exitDrained`" |
| `loadsOf` returns an unlanded load silently | refuse; exits' case (its load of no file) |
| the edge check passes an unlanded import | ci isolation: "an inline import after a cd", "an inline module by another flag, and a computed one" |
| `loadsOf` drops a computed specifier (review 6184b) | loads, release |
| the name check lands `./` alone (as on main; review 6184) | names |
| the model-calls guard passes `root` `""` | model-calls |
| the exits guard passes `root` `"platform"` | exits, and its tree test |
| the release-signing guard passes `root` `""` | release |
| the release-signing walk follows a computed load | release |
| a workspace's `exports` passes (review 6184c) | ci isolation: "name each workspace by its package, and refuse one whose `exports` remaps its name" |
| the closure walk reads relative specifiers alone (no `isWorkspaceNamed`) | postmaster: "sees the files Worker's contract, by its workspace's package"; gateway: "walks a module named by its workspace's package as the path it lands on" |
| `resolved` joins a package-named specifier as a relative one | the same two |
| `resolved` lands a package-named specifier on disk alone, not the walk's `has` | gateway: "walks a module named by its workspace's package as the path it lands on" |
| the walk passes a package-named load that lands on no file | ci isolation: "refuse, in a Worker's closure, a load by its workspace's package that lands on no file" |

The dry run's call (`root` `""`, `has` the tracked files) is the loads case's first half; its
`dryRun` takes `loads` injected, which `cutover.test.ts` already covers.

## Owed

- [x] ~~Whichever of #6181 and `untangle/loads-workspace-named` lands second: delete
  `relativeImports` (`ci/kit/imports.ts`), and move #6181's `resolved` and `pathImports` off
  `workspaceNamed`, which decision 2 removes (`pathImports`: `isWorkspaceNamed`; `resolved`:
  where `pathOf` lands the specifier). The merged tree leaves `relativeImports` with no
  caller, which neither `tsc` nor a guard reports.~~ Done here after #6181 merged:
  `relativeImports` is deleted; `pathImports` takes a path by `isRelative` or
  `isWorkspaceNamed`; `resolved` takes the caller's `has` (the walk's `all` or disk, the
  ban's disk) and lands a package-named specifier by `pathOf`, refusing one that lands on
  no file; #6181's owed line is ticked.
- [ ] `untangle/limits-resolve-path-loads`, once #6183 and #6185 are on main: the limits
  guard's `Modules#resolve` (`ci/guards/limits.test.ts`) lands a constant's import through
  the kit's one resolution, not its own `startsWith(".")` test and `<base>`, `.js`→`.ts`,
  `.ts`, `/index.ts` tries: export from `ci/kit/imports.ts` the per-specifier form `loadsOf`
  is built on (`pathOf` with `root`, so `from`, `has` and the answer are keyed from
  `platform/`), have `loadsOf` and `#resolve` both call it, with `has` by `#read`, refuse a
  specifier that lands on no file, and add a fixture constant imported by its workspace's
  package (`@tinyassets/<ws>/...`) and one by `.` from a folder whose sibling file exists,
  each with a mutation that fails without it.
- [ ] `untangle/walk-path-loads` (#6181 is on main): the closure walk (`walk`) reads its
  edges through `loadsOf` (`root` `"platform"`, `has` by `all` or disk), so the walk's own
  extension tries (`SCRIPTS`, `/index.ts`) and `resolved`'s text join of a relative
  specifier stop being second copies of `pathOf`, and a relative load that lands on no file
  is refused there too; the model-calls guard's header and `sources()` say "reach
  by relative specifiers", which #6181's walk makes stale.

## Sources

- `platform/ci/kit/imports.ts` (`specifiers`, `pathOf`, `walk`, `resolved`, `parted`,
  `packagesOf`, `nameViolations`), `platform/ci/guards/exits.test.ts`,
  `platform/ci/guards/release-signing.test.ts` (`loaded`), `platform/ci/guards/limits.test.ts`
  (`Modules#resolve`), `platform/ci/guards/model-calls.test.ts` (`sources`, `reachesCalls`,
  `modelCalls`), `platform/ci/dry-run.ts`, `platform/ci/kit/cutover.ts` (`dryRun`), read at
  dbf2e9454.
- TypeScript 6.0.3's `resolveModuleName` and `bundlerModuleNameResolver` (`paths` without a
  `baseUrl` needs the host's `getCurrentDirectory`), probed by a scratch script in this
  worktree; `platform/tsconfig.json`; `platform/desktop/package.json` (`main`);
  `platform/sandbox/wrangler.jsonc` (`rules`, `build`), `sandbox/src/modules.d.ts`.
- Reviews 6184, 6184a and 6184b on #6184.
- #6181's head 75e8fcff3: `postmaster-isolation-files.md` decision 4 and Owed, and its
  `ci/kit/imports.ts` diff.
