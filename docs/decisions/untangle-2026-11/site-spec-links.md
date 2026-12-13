# site-spec-links as built (2026-12-13)

`untangle/site-spec-links`, owed by `window-owed-check.md` (its Owed line) and `tasks.md` Step
5's site line: the site's links to the old specs were the cutover guard's three owed rows
(`ci/guards/rules.ts`), set in the site's cutover PR, inside the window, while the window's gate
refuses while one is owed. Research first (Fact 14), at `32c9b7f2e`.

## Research

- **What goes.** The manifest deletes `openspec/specs` in phase `cutover`; the platform's specs
  are `openspec/changes/clean-sheet-platform/specs/`, which ADR-039 decision 2.1 makes the home
  of what is built, and which the manifest keeps. All three files named `openspec/specs` alone:
  `lib/site.ts` (`specs`, and `connectorSpec`, the old connector-surface spec),
  `app/developers/page.tsx` (both links and the printed path) and `public/llms.txt`. The doors'
  spec is the MCP door's, the old connector spec's successor.
- **The rows were the guard's, not the manifest's.** No manifest entry names the site; the rows
  were what `ci` owed the cutover guard. Emptying them leaves `rules.ts` an empty `OWED`, which
  the window's gate still imports. The manifest's edit of `rules.ts` named its `cutover` helper,
  which then has no caller, and was marked `anchors`.
- **The hidden link behind the rows.** `SITE` names paths of the repository, and nothing tied
  them to the tree: the cutover guard holds them only against the manifest, and goes with it.
  The site's own tests run only in `deploy-site-react`, after a merge (`x4.md` decision 3's
  departure, `site-deps.md` section 4). So a site check is a ci guard, as `x4.md` placed the
  identity's.
- **Market leaders** check links against the tree at build time: Docusaurus throws on a broken
  link by default, "to ensure you never ship any broken link"
  (https://docusaurus.io/docs/api/docusaurus-config, read 2026-12-13); lychee's `--offline`
  checks only local links
  (https://github.com/lycheeverse/lychee, read 2026-12-13).

## Decisions

1. **The links** point at the platform's specs: `SITE.specs` at the change's `specs` folder,
   `SITE.connectorSpec` at `doors/spec.md`, `llms.txt` the same. The developers page links them
   through `SITE` as before; its printed path becomes "The platform's specs", and its claim that
   the specs are "written after it works" becomes that they "change with the code", which the
   platform's specs do (each PR edits them).
2. **One repository URL:** `repo` is the legal record's `platform_repo` (its docstring says so),
   as `contact` is its `contact`. Every repository link in `SITE` is built from it, and the legal
   page's licence link and the fine print's repository from `SITE.repo`, as `layout.tsx`'s link
   is: the URL's twelve copies in the site's sources become the legal record's one. `llms.txt` is
   static and keeps its two; the guard holds them to the record (decision 3).
3. **The guard** (`platform/ci/guards/site-links.test.ts`) reads what the site publishes and
   builds its pages from: its folders (`app`, `components`, `lib`, `public`) and the source of
   each package it takes from this repository, a `file:` dependency of its `package.json`
   (`WebSite/design-system/src`, which `build.mjs` bundles into the `dist` that `next.config.mjs`
   transpiles); and every string of `SITE` and of the legal record, each loaded as the site
   loads it. A link to a path of main names a path git lists in the checkout: written out, with
   or without a scheme or `www.`, by any of GitHub's routes (`tree`, `blob`, `raw`, `edit`,
   `commits`) or on its raw host (with or without `refs/heads`), or built in a template or a
   concatenation on a `SITE` or `legal` string or on a name a file declares from one
   (`const base = SITE.repo;`), which the guard follows through that file. Any other reference
   to the repository fails the guard, as one it cannot read to a literal path (Fact 8): a link
   that goes on with a computed part (`${SITE.repo}/blob/main/${path}`, `+ path`), a member of
   one of those strings (`.replace`), one used anywhere but whole (a call's argument, a ternary,
   an assignment), an exported declared name, and the records taken whole (`= SITE`, `SITE[`,
   `SITE as`, `site.SITE`). Every GitHub repository those files and values name, with or without
   its scheme, is `platform_repo`'s, so a rename that leaves a copy fails. A `platform_repo` that
   is no GitHub repository's URL fails the guard. It runs on every PR, and in the dry run's ci
   leg on the manifest's tree, so it holds the site past the cutover, where the cutover guard is
   deleted. The fine print's repository is printed whole (`{SITE.repo}`), its scheme with it,
   since the guard refuses the `.replace` that dropped it.
4. **`rules.ts` owes nothing**, and the manifest's edit of it is exact: its docstring's last three
   lines, the manifest's guard and the window's gate, are whole lines the edit cuts. The `anchors`
   mark goes, so the gate counts one anchored entry fewer (92). The gate now refuses on
   `commitments-owed` and `manifest-anchored` alone.
5. **Copy left for the cutover:** the developers page's seven-handle table and Python source path
   describe the old stack, true of what serves `/mcp` until `routes`. `tasks.md`'s site line,
   the site-at-the-cutover PR's, now names them.
6. **The shared logs read as built:** `manifest-content.md`'s note on the site's links and its
   window line, and `window-owed-check.md`'s finding. `manifest-content.md`'s
   `untangle/manifest-apply-ci` line named `rules.ts`' anchored edit, made exact here, so it is
   closed as re-scoped and the rest owed anew to the same branch.

## Retro-check (Fact 17), open PRs read 2026-12-13

#6077, #6076, #6075, #6074, #6073, #6072, #6069 and #6068 touch `tasks.md` (none at Step 5's site
line) and `docs/commitments.md`; #6069 adds an anchored manifest entry of its own. None touches
`WebSite/`, `ci/guards/rules.ts` or the manifest's `rules.ts` entry, so either order merges.
#6034, #5692 and #5343 touch none of these files. No commitments row changes state.

## Owed

- [ ] A pull-request job runs the site's tests and build (`npm test`, `npm run build` in
  `WebSite/site-react`), required through `required-tests` with its pins
  (`ci/guards/legs.test.ts`, `required-checks.test.ts`) and the manifest's `tests.yml` edit:
  today they run only at the deploy, after a merge, so a site change merges untested
  (`untangle/site-leg`).
