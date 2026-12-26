# postmaster-isolation-files as built (2026-12-20)

`untangle/postmaster-isolation-files`, found while fixing #6173: the postmaster's isolation
guard (`platform/postmaster/guards/isolation.test.ts`, its rule `rules.ts` `IMPORTS`) banned the
names of the owner world's other bindings (`FILES`, `GATEWAY`, `BLOBS`, `CODEMODE_VM`,
`SANDBOX`) over the postmaster's import closure, but not the files those planes are built from.
`import { namespace } from "./files.ts"` added to `platform/contract/src/doors.ts`, which the
postmaster reads, passed the guard 10 of 10. So "the postmaster never reaches the files plane",
which the postmaster's own design decides (`postmaster-worker.md` decision 4: it binds `OWNER`,
held by its config, isolation and layers rules; `package-directory-2.md` Fixed (review 6143) 1
adds the owner directory, `DIRECTORY`, which it reads; no plane; `postmaster/src/index.ts`'
header; `postmaster/guards/rules.ts` `CONFIG` and `IMPORTS`), held only by how the code
happened to be written. Read at main d7f5de1df; review 6181's three findings since, below.

## Research (Fact 14)

- **The rule and its checker.** `ImportRules` (`platform/ci/kit/imports.ts`) holds a
  workspace's banned names; `isolationTests` holds them over `reach(rules)`, every module
  the workspace's sources reach by a relative specifier, type imports included, each checked
  as the workspace's own. A plane's contract names none of the bindings it is the contract
  of (`contract/src/files.ts` names `FILES` only in a comment), so a name can never see it.
- **What a workspace may import is the layer table's** (`ci/kit/layers.ts`), by direct edge
  alone: a Worker's source may import the whole contract, and the contract layer imports
  itself freely, so `doors.ts` importing `files.ts` breaks no layer. The table's
  `SOLE_IMPORTERS` limits a module's importers, again by direct edge.
- **The per-workspace `outside` lists wave 2 deleted** (`untangle-2026-11-wave-2.md` B1, #5494)
  were allow-lists of every contract module a workspace's source might import: each new
  import edited them, so the layer table took their place and each workspace kept only
  banned names. A deny-list of a plane's contract changes only when a plane does, so it
  brings back none of that churn.
- **The other workspaces' guards.** Of the Workers with `ImportRules`, the codemode Worker
  pins its closure exactly (five files), and the gateway's "reaches no owner" holds by the
  names `OWNER` and `getByName`, so the same gap stood there: the owner object's contract
  (`owner-doors.ts`, `owner.ts`) names neither. The contract, the source records and the
  importer bind no plane, and the first two pin their closures by folder. The binder guard
  (`doors/guards/binder.test.ts` "pins where each Worker's rules let it name objects") reads
  each Worker's `NAMED_OBJECTS` from its own `rules.ts`: the one rule is a Worker's rules as
  data, held by the shared kit.
- **How the walk reads an edge** (review 6181): `relativeImports` kept only `.`
  specifiers, so a source naming a module by its workspace's package
  (`@tinyassets/contract/src/files.ts`) was walked by no closure and seen by no ban, while
  the layer table holds it as the path it lands on (`pathOf` → `workspaceNamed`) and npm
  links the workspace, so the bundler resolves it. No source names one today; the ci
  isolation guard's fixtures do.
- **The postmaster's real closure** at d7f5de1df, 40 files: its two sources and 38 of the
  contract's. Its generated `env.ts` types `OWNER` by `OwnerDoors`, whose door types
  (`owner.ts`) import the gateway's metering types (`gateway.ts`) and the egress door's
  (`egress.ts`), which import the sandbox's network rule (`sandbox.ts`), each by
  `import type`.
  `files.ts`, `codemode.ts` and `migrate.ts` are not in it. On main `doors.ts` imports no
  `files.ts`, and #6173's head (a80774e4e) keeps `GET_READS` in `limits.ts`, so no order
  between the two PRs is needed.

## Decisions

1. **One rule: a workspace's `IMPORTS` names, beside its banned names, the modules its whole
   import closure never holds** (`unreached`, each a path from `platform/` and its reason).
   `isolationProblems` refuses each import of one, by the path its specifier resolves to
   (`resolved`, so `./../../contract/src/../src/files.ts` is `files.ts`), over every way the
   walk itself reads an import (`pathImports`: imports, re-exports, type imports), so
   the walk and the ban never disagree on what an edge is. The closure test refuses a banned
   path that is no file (`unreachedProblems`, by `isFile`: a folder or a renamed file names
   nothing an import lands on, review 6181), so no ban is left that sees nothing. The problem
   names the importer: `contract/src/doors.ts: imports contract/src/files.ts, which the
   postmaster never reaches: <reason>`.
2. **What the postmaster never reaches: each banned name's own module, where the owner's
   door types leave it unreached.**
   - `contract/src/files.ts`: the files Worker's contract (`FILES`, and the object keys of
     its `BLOBS` bucket), which it never binds.
   - `contract/src/codemode.ts`: the codemode Worker's contract (`CODEMODE_VM`), which it
     never binds.
   - `contract/src/migrate.ts`: an object's tables' migrations (`storage`): it keeps
     nothing.
   - Not `contract/src/gateway.ts` or `contract/src/sandbox.ts`: the postmaster reaches
     each by types alone, through the owner's doors its `OWNER` is typed by (generated, as
     every binding is, from `contract/services.json`). Types cross no binding and are
     erased from the bundle; `GATEWAY` and `SANDBOX` stay banned by name over the same
     closure, and `CONFIG` binds neither. Holding them by file would need a second closure
     that skips type imports, a second reading of an edge for one Worker.
   - `process` has no module.
3. **The gateway, Fact 17's retro-check**: its "reaches no owner" now holds by file too.
   `contract/src/owner-doors.ts` (the owner object's doors, which a stub of it is typed by:
   it calls none) and `contract/src/owner.ts` (the owner's door types, which build on the
   gateway's own `Metering`, so the gateway sits beneath them). Neither is in its closure.
   The codemode Worker already pins its closure by path, the other workspaces with
   `ImportRules` bind no plane, and no other Worker has `ImportRules`.
4. **The closure walks a workspace named by its package as the path it lands on**
   (review 6181): `pathImports` takes a relative specifier or one `workspaceNamed` lands,
   and `resolved` holds the latter where `workspaceNamed` puts it, the layer table's own
   resolution, not a second copy. So the walk, the banned names over it and `unreached` all
   read it. `relativeLoads` (the exits, model-calls and dry-run guards' reader) still reads
   relative specifiers alone: its callers key their files from the repository root or from
   `platform/`, so where a package-named load lands is the caller's to say (owed below).
5. **`resolved`'s extension pattern is one constant** (`EXTENSION`), which the ban strips
   from its paths too, so a spelling with or without `.ts` is one module.
6. **The commitments table is unchanged**: the `postmaster` row's proof cites the binder's,
   the postmaster's and the outbox's tests, none of this guard's, and no test is renamed
   (`python3 scripts/commitments.py` exits 0).

## Mutations

Each run once on the built tree with `npx vitest run` on the files named, and restored
(`/home/user/ta-work/postmaster-isolation-files/mutations.log` on the build host):

| Mutation | Result |
|---|---|
| `import { namespace } from "./files.ts"` added to `contract/src/doors.ts` | postmaster: "finds nothing over the whole import closure" fails, naming `contract/src/doors.ts` |
| the same, under main's rule (no `unreached`) | the closure test passes, as on main; only the new "sees" cases fail (six, run before review 6181) |
| the kit's check off (`isolationProblems` reads no `unreached`) | postmaster: its seven new "sees" cases (rerun after review 6181); gateway: "sees the owner object's doors", "sees the owner object's door types" |
| `files.ts`'s entry spelled `filez.ts` | the closure test (no such file) and the five `files.ts` "sees" cases (rerun after review 6181) |
| `files.ts`'s entry dropped | "sees the files Worker's contract", "..., spelled another way", "... types", "..., re-exported" (run before review 6181 added "..., by its workspace's package") |
| `codemode.ts`'s entry dropped | "sees the codemode Worker's contract" |
| `migrate.ts`'s entry dropped | "sees an object's migrations" |
| `import type { OwnerDoors } from "./owner-doors.ts"` added to `contract/src/wake-records.ts` | gateway: "finds nothing over the whole import closure"; the postmaster's passes, as its doors are its own |
| the gateway's `owner.ts` entry dropped | gateway: "sees the owner object's door types" |
| `import { namespace } from "@tinyassets/contract/src/files.ts"` added to `contract/src/doors.ts` (review 6181) | postmaster: "finds nothing over the whole import closure", naming `contract/src/doors.ts` |
| the same, the walk reading relative specifiers alone (`pathImports` as `relativeImports`) | the closure test passes; postmaster: "sees the files Worker's contract, by its workspace's package"; gateway: "walks a module named by its workspace's package as the path it lands on" |
| `unreachedProblems` by `existsSync` (a folder passes) | kit: "refuses a module a workspace never reaches that is no file: a folder, or no path" |

## Owed

- [x] ~~`untangle/loads-workspace-named`: `relativeLoads` (`ci/kit/imports.ts`; the exits
  guard, the model-calls guard's `reachesCalls` and `ci/dry-run.ts`) reads a load that names
  a workspace by its package as the path it lands on, as the closure walk now does
  (decision 4), in each caller's own keys.~~ #6184: `loadsOf(from, source, has, root, asks)`
  replaces it, landing each path on the file a run loads, by the runtime's rule alone
  (`pathOf`: the file it names, else esbuild's extensions, else a folder's `main`, then its
  index, never a declaration it does not name), in the caller's keys, as each reader asks:
  `"runs"` (the exits guard) leaves a load of types alone out, `"compiles"` (`reachesCalls`,
  the dry run) keeps it and a script's declaration; it refuses one that lands on no file;
  `resolved` lands a package-named specifier
  by `pathOf` too, `pathImports` takes it by `isWorkspaceNamed`, and `relativeImports` is
  gone (`loads-workspace-named.md`).

## Sources

- `platform/ci/kit/imports.ts` (`ImportRules`, `isolationProblems`, `closure`, `walk`,
  `isolationTests`), `platform/ci/kit/layers.ts` (the Worker layer, `SOLE_IMPORTERS`), each
  `guards/rules.ts` and `guards/isolation.test.ts`, `platform/doors/guards/binder.test.ts`,
  read at d7f5de1df; the postmaster's and the gateway's closures listed by `closure()` there.
- `untangle-2026-11-wave-2.md` B1 (the deleted `outside` lists) and `965ecd7c2^`'s
  `gateway/guards/rules.ts`; `postmaster-worker.md` decisions 4 and 5.
- `postmaster-worker.md` decision 4; `platform/postmaster/src/index.ts`' header;
  `docs/commitments.md`'s `postmaster` row, for decision 6.
- Review 6181 (threads 4992089774, 4992089780, 4992089782) at 3e9dbf100; `pathOf`,
  `workspaceNamed`, `landing` and `isFile` in `ci/kit/imports.ts`.
- #6173's head a80774e4e: `contract/src/doors.ts` and `contract/src/limits.ts`' imports.
