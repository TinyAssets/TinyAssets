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
    `sources()` holds code alone (`KINDS`), so the files it reads are not the files a load
    may land on: its tree test (`test:sizes`, a large one, outside `npm run test -w ci`)
    refused `contract/src/wake-records.ts`' load of `../wake-kinds.json` once a load that
    lands nowhere was refused (CI on 9e0ff0790). The resolver lands it
    (`resolveJsonModule`); the guard's `has` did not hold it.
  - Over every tracked script under `platform/` and `.github/`, with the tracked files as
    `has`, every load lands, none refused (a scratch probe on 75a7ea3ac, of those two
    folders alone; the 8d1703eed probe below gives the counts). No script there
    loads a `.wasm`, `.txt`, `.sql` or other data file by a path. The dry run reads the
    whole repository (`treeFiles(["."])`): outside those folders, the WebSite's scripts load
    18 `.css` files by a relative path (`WebSite/design-system/src/components/Button/
    Button.tsx`' `import "./Button.css"`), which land only by the exact path (decision 2;
    review 6184g): on 75a7ea3ac they would have been refused. Over the whole repository on
    8d1703eed (`probe-land.mts`, every specifier a type's too), all 5,024 path loads land,
    none refused and none on a declaration: under `platform/` and `.github/` 4,799 on `.ts`,
    83 on `.json`, 33 on `.mjs`, 1 on `.js`; outside them 46 on `.tsx`, 27 on `.ts`, 18 on
    `.css`, 10 on `.js`, 6 on `.json`, 1 on `.mjs`. `treeFiles` holds text
    files alone (one with a NUL byte is left out), so a caller whose `has` is its texts
    refuses a load of a binary file.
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
  - never lands a specifier on a file it compiles no module of (`./x.wasm`, `./schema.sql`,
    `./page.html`): it tries `x.wasm.ts`, `x.wasm.d.ts` and the like, never `x.wasm` itself,
    which a bundler (wrangler's default module rules) loads as it is, and which main's
    `landing` tried first (review 6184f); so where a declaration of it exists (the per-file
    pattern of typed CSS modules and wasm typings), it lands on the declaration (review
    6184g); and its extension substitution tries a declaration before a JavaScript module
    (`x.mts`, `x.d.mts`, then `x.mjs` for `./x.mjs`; `x.d.ts` before `x.js`), so `./x.mjs`
    with `x.d.mts` beside it lands on the declaration, and a guard would follow it, never
    the code (review 6184h, from TypeScript's documented substitution order); the same
    holds where the specifier leaves the extension off (`./x` tries `x.ts`, `x.tsx`,
    `x.d.ts`, then `x.js`) or names a folder (`index.d.ts` before `index.js`), where no
    exact path answers (review 6184i), and a folder's `package.json` `types` comes before
    its `main` (review 6184j). Four reviews each found a declaration taken over the code by
    another spelling: the resolver answers where a module's types are, not what a run
    loads, so decision 2 drops it for path loads;
  - reaches a workspace by its package either through npm's link (`node_modules`, then
    `realpath`: the disk alone answers, so a caller's overlay is never asked) or through
    `paths` mapping each workspace's name to its folder: then the caller's `has` answers,
    as for a relative load. No workspace has `exports`, which `paths` would bypass;
  - leaves a Worker's build output (`../dist/runner.mjs`, which the sandbox's build writes
    and its config imports as data) unresolved until it is built;
  - costs about 0.03 ms a resolution; the layer table over the tree's 809 scripts ran in
    1.4 to 3.4 s with it and 1.2 to 2.8 s with `landing` on this host, within its noise.
  Decision 2 took it until review 6184j and drops it now ("What runs a load").
- **What runs a load** (review 6184j). esbuild, which bundles the Workers (through wrangler) and
  the memory legs, tries the named file, then, for a JavaScript name that is no file, its
  TypeScript one (`.js` and `.jsx` as `.ts`, `.tsx`; `.mjs` as `.mts`; `.cjs` as `.cts`), then a
  stem with its default `resolveExtensions` (`.tsx`, `.ts`, `.jsx`, `.js`, `.css`, `.json`),
  which no build here changes (no `resolveExtensions` under `platform/` or `WebSite/`), then a
  folder by its `package.json` and its `index`. Its `mainFields` take `browser` and `module`
  before `main` for a browser-like platform, and the memory legs set `module` before `main`
  (`gateway/memory/egress.mjs`, `owner/memory/leg.mjs`), so a folder whose manifest names those
  runs another file than `main`. Vite (the tests) tries `.mjs`, `.js`, `.mts`, `.ts`, `.jsx`,
  `.tsx`, `.json`: another order, which matters only where one stem has two files. Node loads
  only the name written in an ES module; an extensionless load in a Node script fails when it
  runs. None of them loads a declaration it was not named. The manifests that name an entry:
  `platform/desktop` and `desktop-app` (`main` alone) and `WebSite/design-system` (`main`,
  `module`, `exports`, `types`). Over the whole repository (`probe-land.mts`, the tracked
  files as `has`), on 4f5219ac2, before main's merge, decision 2's rule lands each of 4,982 path
  loads on the same file as cc7a60f35's resolver rule did, and refuses none
  (`land-before.jsonl`, `land-after.jsonl`); on 8d1703eed, merged with main, 5,024, none
  refused and none on a declaration (`land-k.jsonl`).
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
- **#6181's side.** #6181 merged first (e9bbb7348): it read package-named specifiers in the
  closure walk (`pathImports`, `resolved`, by `workspaceNamed`, which this removes). Main is
  merged here and the walk moved onto `isWorkspaceNamed` and `pathOf` (decision 9).
- **Each caller's `has`, after review 6184d** (every `loadsOf`, `pathOf` and `resolved`
  caller): the layer table's is its files or the disk; the ban's (`isolationProblems`) the
  disk; the exits and release-signing guards' every text file under `platform/`
  (`treeFiles`), so a binary one was refused loudly (until review 6184g: decision 6); the
  dry run's every tracked file. Two
  held less than a load may land on: the model-calls guard's (`sources()`, code alone) and
  the closure walk's package-named one (`onDisk`, which never reads a `<folder>/src/` file,
  so `@tinyassets/sources/src/model-ranking.json` was refused while `./model-ranking.json`
  was not).

## Decisions

1. **One reader, `loadsOf(from, source, has, root, asks)`**, in place of `relativeLoads`:
   what a module loads, as its reader asks it, split as the layer table splits them (`parted`):
   the paths `pathOf` lands, the packages named, and `<computed in <file>>` for a file that
   computes one, as `packagesOf` names it. `asks` is a `LoadQuestion`, `"runs"` or `"compiles"`,
   defined in its doc comment as a rule, not a list of exceptions, and nowhere else: every other
   place names the question and points there (reviews 6184j to 6184n: each round found another
   place describing a question in its own words, claiming more than it did). Every reader states
   which it asks: the exits guard and the release-signing walk `"runs"`; the model-calls guard
   (`reachesCalls`), since a type import can type a member as pi-ai's, and the dry run
   (`treeLoads`, which `dry-run.ts` calls and a fixture holds), since its checks typecheck the
   tree it leaves, `"compiles"`. `TYPED_BY`'s declaration is added beside the script, not in its
   place: the dry run must keep both files, and the model-calls guard asks only whether pi-ai is
   reached (review 6184l). The model-calls guard reads a reached script no source holds (a
   declaration in a Worker's `src/`) from the program, else the disk, else it fails, and a file
   a Worker's config imports as data from neither, by its one test of data, `dataFiles` (reviews
   6184m, 6184n). What the rule does not follow could reach a cutover by a declaration beside a
   file that is no script (`x.css.d.ts`): a kept file's load of `./x.css` whose `x.css` and
   declaration the cutover deletes is refused as a load of no file, and one whose declaration
   alone goes fails the dry run's typecheck, each loudly. No tracked file has such a declaration
   today. Both questions land by the same `pathOf`, so a load of types alone of a lone
   declaration names it (`./t.d.ts`) or is refused. The layer table holds every specifier, a
   type's too, as an edge. `root` is the folder the caller keys from (`""` or `"platform"`), and
   `pathOf` alone, the per-specifier form `loadsOf` and the walk's `resolved` are built on,
   moves `from`, `has`'s questions and its answers between the caller's keys and the root: the
   exits guard and the dry run `""`, the model-calls and release-signing guards and the walk
   `"platform"`, the layer table `""`. A workspace's package name is matched by `namesPackage`,
   the layer table's own test, through one lookup (`packageWorkspace`) that `isWorkspaceNamed`
   and `pathOf` share (review 6184l).
2. **A path load lands on the file a run loads, by the runtime's rule alone** (`pathOf`,
   reviews 6184f to 6184j): the file the specifier names, where the caller's `has` holds it or
   it is a Worker's build output (`isBuilt`, decision 4), whatever its extension; else, for a
   JavaScript name, its TypeScript file (`WRITTEN_FOR`); else the stem with each of esbuild's
   default extensions in its order (`STEM`); else, as a folder, the entry its `package.json`'s
   `main` names (`mainOf`, the manifest read from disk as a bundler reads it), by the same rule,
   then the folder's `index` by `STEM`. A specifier that names a folder alone (`FOLDER_ONLY`:
   `.`, `..`, a trailing `/`), or a workspace's package name alone (`@tinyassets/desktop`, which
   npm links to the folder; review 6184k), takes the folder's rule only. A declaration lands
   only where a specifier or a `main` names it; no extension tried is one, so a value load whose
   only file is a declaration lands on none. A manifest with `exports`, `module` or `browser`
   fails (`mainOf`, and `packageNames` for every workspace): a bundler takes those before
   `main`, by its platform; its types (`types`, `typings`, `typesVersions`) are never read. A
   specifier with a query or a fragment (wrangler's `./x.wasm?module`) names no file, and
   nothing out of the repository, by a relative or a package-named spelling (both joined, so
   normalized), is read or landed on: each lands on no file (decision 3). TypeScript's resolver
   is dropped for path loads (review 6184j): it answers where a module's types are, and four
   reviews found it taking a declaration over the code by four spellings (`x.wasm.d.ts`,
   `x.d.mts`, an extensionless or folder `x.d.ts`, a manifest's `types`). The guard takes
   esbuild's order for every script, a Node one's too: it names the file a load lands on, and a
   Node script's extensionless load fails loudly when it runs. What names a path is one test
   each: `isRelative` (`/^\.\.?(?:\/|$)/`, which `packagesOf`, the reference filter and the
   closure walk's `pathImports` read too) or `isWorkspaceNamed`; any other is a package. The ci
   isolation guard's spellings table holds the rule in both roots: a named file beside its
   declaration, by path and by package; `.mjs`, `.cjs` and `.js` beside `.d.mts`, `.d.cts` and
   `.d.ts`; extensionless, by path and by package; a folder's `index.js` beside `index.d.ts`, by
   name and by a trailing `/`; a `.js` written for `.ts`; a dotted name; a package's `main`,
   beside a file of its name too; an unbuilt build output; and, landing on none, a value load
   beside a lone `.d.ts`, a named `.mjs` beside a lone `.d.mts`, `?module`, a trailing `/` after
   a file, a path out of the repository by a relative and a package-named spelling, a named file
   not held. `mainOf`'s case holds a manifest's `main` beside its `types`, `typings` and
   `typesVersions`, and refuses `module`, `browser` and `exports`, as a folder load of
   `WebSite/design-system` is refused.
3. **A path that lands on no file is refused by every reader but the closure walk's
   relative loads (owed) and the ban, which bans files** (review 6184g). `pathOf` returns
   undefined for it: the edge check reports `<from> imports <specifier>, which lands on no
   file`, `loadsOf` throws, the name check checks only what lands, and the walk refuses a
   package-named one (decision 9). By decision 2 that covers a value load whose only file
   is a declaration, a specifier with a query, and a path out of the repository by any
   spelling (review 6184j). The walk joins a relative one as text and follows
   nothing for it (`untangle/walk-path-loads`), and the ban matches it to no module.
   Workflow fixtures whose inline import named no file now say so.
4. **A Worker's build output lands where it names** (`isBuilt`): each Worker config's
   `rules` `Data` globs (the sandbox's `dist/runner.mjs`), which its build writes before
   wrangler bundles it, so `sandbox/src/runner-bytes.ts`' import is one load, built or not.
   It is for an output on no disk at check time; one that is built is a file `has` holds.
   It is asked as the file a specifier names (decision 2), so it holds whatever the
   output's extension (review 6184h).
5. **The name check lands through `pathOf`** (reviews 6184, 6184h): it takes the module
   `pathOf` lands, the edge check's own, so a package-named import of a limited module, and
   one by `.`, is name-checked.
6. **A caller's `has` is the files that exist, not the texts it reads.** The model-calls
   and release-signing guards read code (`sources()`, `tree()` and a fixture's overlay) but
   ask `has` of those and every file under `platform/` (the kit's `platformFiles`, one
   `Set` of the names `treePaths` lists, binary ones kept, keyed from there), so a load of
   a data file lands and is not followed as code, a binary one too; the exits guard asks
   the names `treePaths` lists under `platform/` (keyed from the root), its fixture the
   texts it is given and the binary file it names (review 6184g); the closure walk asks its
   files or any file on disk (`isFile`), as its data-file branch does; the layer table, the
   ban and the dry run already asked every file. Decision 3's refusal is what showed the
   gap: before it, the unlanded load was returned, unread, and silently left out.
7. **The exits guard's check is a function** (`drainers`, `unread`), so its fixture runs the
   tree's check.
8. **The release-signing guard's `loaded` walks through `loadsOf`** (`root` `"platform"`,
   its texts the files it is given, the files under `platform/` read once, `tree()`, its
   `has` those and `platformFiles` (decision 6)), and its regex is gone. A file with no text
   (a binary one) is reached and not followed. A computed load fails it (no walk can follow
   one), as does a load of no file.
9. **The closure walk lands a package-named specifier through `pathOf`** (after #6181
   merged): `pathImports` takes a path by `isRelative` or `isWorkspaceNamed`, `resolved`
   lands a package-named one by `pathOf` over the caller's `has` (the walk's files or disk,
   the ban's disk), the walk refuses one that lands on no file, and `relativeImports`, with
   no caller, is gone. The ban reads only files the walk reached, and a load that lands on
   no file on disk is no module it bans, each of which is a file (`unreachedProblems`). A
   relative one is still joined as text and tried by the walk's own extensions (owed:
   `untangle/walk-path-loads`).

## Mutations

Each run once with `npx vitest run` on the ci isolation, exits, model-calls and
release-signing guards, and restored, by `mutate.py` (the first fifteen rows), and the
postmaster and gateway isolation guards too by `mutate-merge.py`, `mutate-data.py` and
`mutate-f.py` (`/home/user/ta-work/loads-workspace-named/` on the build host, each with its
log). Every row was run again on the head after review 6184f moved the keying into
`pathOf` (`mutations-rerun.log` and the others), each killed by the cases named. Review
6184g's rows (the exact path, the exits and release-signing guards' `has`) were run on its
fix by `mutate-g.py` (`/home/user/ta-work/6184/`, with `mutate-g.log`), and the
model-calls `treeFiles` row again, on the kit's `platformFiles`. Review 6184h's rows and
every exact-path row again were run on its fix by `mutate-h.py` (`mutate-h.log`, same
folder). Review 6184i's rows, every row of decision 2's rule, and the `root` and unlanded
rows were run on its fix by `mutate-i.py` and `mutate-i2.py` (`mutate-i.log`,
`mutate-i2.log`). Review 6184j's rule replaced every resolver row: its rows, and the `root`
and unlanded rows again, were run on its fix by `mutate-j.py` and `mutate-i2.py`
(`mutate-j.log`, `mutate-j2.log`), each killed by the cases named. "Spellings" is the ci
isolation guard's table "land a path load on the file a run loads, by the runtime's rule
alone, in each root's keys: …", by its row; "entry" its "take a folder's entry from its
`main` alone, never its types, …"; "types" its "answer each question (`LoadQuestion`) for a
load of types alone and a script's declaration, …". Review 6184k's rows were run
on its fix by `mutate-k.py` (`mutate-k.log`), each killed by the cases named; "pi-ai by a
type" is the model-calls guard's "finds a call on a receiver it cannot resolve where the
module reaches pi-ai by a path, …, by a load of types alone too, and only there". Review
6184l's rows were
run on its fix by `mutate-l.py` (`mutate-l.log`), each killed by the cases named; "dry run" is
the ci isolation guard's "read the repository's loads as the dry run asks them: …". Review
6184m's rows were run on its fix by `mutate-m.py` (`mutate-m.log`), and review 6184n's by
`mutate-n.py` (`mutate-n.log`), each killed by the model-calls guard's "finds a call on a
receiver it cannot resolve where the module reaches pi-ai by a landed script's declaration,
which no source holds, and never by a Worker's data".
"Loads", "main", "refuse", "names" and "release" are the ci isolation guard's "land each
path, a workspace's package's too, by the caller's files, in its keys", "land a folder on its
package.json's main: by its workspace's package, and by `..`", "refuse a load that lands on
no file the caller holds", "checks the names taken of a limited module wherever its import
lands it: …" and the release-signing guard's "follows the checker's load of the desktop's
build by its workspace's package, a folder's load to its index alone, reaches a binary file
of the tree, not a load of types alone, and refuses a computed one"; "exits" and
"model-calls" are those guards'
package-named cases.

| Mutation | Result |
|---|---|
| `loadsOf` reads no specifier naming a workspace by its package (as `relativeLoads` did) | loads, main, refuse, release, exits, model-calls |
| `pathOf` ignores `root` (review 6184f moved the keying there from `loadsOf`) | loads; spellings: each by its package; ci isolation: "land, in a Worker's closure, a data file in a workspace's `src/` by its package" |
| `isRelative` reads `.` and `..` as packages, as on main | names, loads, main |
| a folder's `main` is not read (review 6184b) | main; spellings: "a package's main" |
| the landing asks the disk, not the caller's `has` | names, loads, and the layer table's cases |
| a package-named specifier joined as a relative one | names, release, and the layer table's cases |
| a Worker's build output is no file until built | exits: "reads every module that ends by `exitDrained`"; spellings: "a Worker's build output, unbuilt" |
| `loadsOf` returns an unlanded load silently | refuse |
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
| the closure walk's `has` by `onDisk` (no file in a `src/` folder; `mutate-data.py`) | ci isolation: "land, in a Worker's closure, a data file in a workspace's `src/` by its package" |
| no named file: a path tried by its extensions alone (reviews 6184f, 6184g) | the layer table's tree cases ("find every import where its layer may import it, …") |
| the named file keyed from the repository root, whatever `root` | loads; spellings: the named files, `.mjs` |
| the named file asks `has` alone, not `isBuilt` (review 6184h) | spellings: the build output; exits: "reads every module that ends by `exitDrained`" |
| no TypeScript file for a JavaScript name (`WRITTEN_FOR`) | spellings: "a `.js` written for `.ts`" |
| no extension tried on a stem | the layer table's tree cases |
| a stem tries a declaration first (review 6184i) | spellings: extensionless (both), the folder, the trailing `/` |
| a folder's types read before its `main` (review 6184j) | entry |
| `mainOf` refuses `exports` alone, not `module` or `browser` (review 6184j) | entry |
| no folder's index | names, loads; spellings: the folder |
| the named file asked of a specifier naming a folder alone (review 6184i) | names, loads; spellings: "a trailing slash after a file" |
| a path out of the repository held (reviews 6184i, 6184j) | spellings: out of the repository, both |
| a package-named specifier joined, not normalized (review 6184j) | spellings: "a path out of the repository, by a package" |
| `loadsOf` keeps a load of types alone whatever it is asked (review 6184j) | types; exits: "sees a module that loads `exitDrained` …, and not one that loads its types alone"; release |
| `loadsOf` leaves a load of types alone out whatever it is asked (review 6184k) | types; model-calls: "pi-ai by a type" |
| the model-calls guard asks `"runs"` (review 6184k) | model-calls: "pi-ai by a type" |
| the exits guard asks `"compiles"` | exits: "… and not one that loads its types alone" |
| the release-signing walk asks `"compiles"` | release |
| a workspace's package name alone tried as a file first (review 6184k) | spellings: "a package's main, a file beside its folder" |
| the dry run asks `"runs"` (review 6184l) | dry run |
| the dry run reads a file it does not track | dry run |
| no `TYPED_BY` declaration for `"compiles"` (review 6184l) | types; dry run |
| the `TYPED_BY` declaration for `"runs"` too | types |
| a declaration beside a script taken in its place | types; dry run |
| `.mjs`'s declaration named as `.js`'s | types |
| the model-calls guard reads no reached script that no source holds (as on aebcedc54; review 6184m) | model-calls: "… a landed script's declaration, which no source holds" |
| the model-calls guard's `has` lacks the program's files | the same |
| the model-calls guard reads a Worker's data as code where no source holds it (review 6184n) | the same |
| `resolved` keys a landed path from the repository root (root `""`) | ci isolation: "land, in a Worker's closure, a data file in a workspace's `src/` by its package"; gateway: "walks a module named by its workspace's package as the path it lands on" |
| the model-calls guard's files the text files alone (`treeFiles`, not `treePaths`; since review 6184g the kit's `platformFiles`) | model-calls: "follows a module's loads past a data file of the tree (`.json`, a binary `.png`), …"; release |
| the exits guard's `has` the texts it reads alone (`all.has`; review 6184g) | exits: "sees a module that loads `exitDrained` by a path, …, past a load of a binary file" |
| the release-signing guard's `has` the texts it reads alone (`files.has`; review 6184g) | release |
| the release-signing walk refuses a reached file with no text | release |
| the model-calls guard's `has` as the code it reads alone (`mutate-data.py`) | model-calls: "follows a module's loads past a data file of the tree (`.json`, a binary `.png`), …" (one in `contract/`, one beside its module); on the tree, its `test:sizes` case "finds a model call, …" (as CI on 9e0ff0790) |

The dry run's call is `treeLoads` (`root` `""`, `has` the tracked files, `"compiles"`), held by
the ci isolation guard's "read the repository's loads as the dry run asks them: …"; its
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
  `.ts`, `/index.ts` tries: `#resolve` calls `pathOf(from, specifier, has, "platform")`
  (exported here, the per-specifier form `loadsOf` is built on), with `has` by `#read`,
  refuses a specifier that lands on no file, and add a fixture constant imported by its workspace's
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
