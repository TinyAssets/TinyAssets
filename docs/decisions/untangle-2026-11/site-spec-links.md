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
  The site's own tests ran only in `deploy-site-react`, after a merge (`x4.md` decision 3's
  departure, `site-deps.md` section 4). The first build read the site's sources in a ci guard,
  as `x4.md` placed the identity's.
- **Again, at review (Fact 14):** four rounds each found one more spelling the source guard did
  not read. The last three were the legal record's JSON imported in a page, a JSX prop, and an
  object or spread. No reading of the source can be complete, since any import, prop or object
  forwards the string. The static export (`output: "export"`) prerenders every page, so its HTML
  and payloads hold every link a page renders, as a full URL. Its client bundles hold the parts
  of a link a page builds in the browser, as routes standing apart from the host
  (`"".concat(d,"/tree/main/desktop-app")`).
- **The bundles parsed, not matched (Fact 14, review 6320597901):** three more rounds each found
  a join the regex reader of bundles did not see (a template plus a tail, a parenthesis among
  a `.concat(`'s earlier arguments, a piece's own `.concat(` cut at the match), so matching
  minified JS was the wrong shape.
  - The site already depends on a parser: `typescript` 5.9.3 is a direct devDependency
    (`package.json`, `package-lock.json`), which `npm ci` installs in the `site` job and the dry
    run. `@babel/parser`, acorn and esbuild are only in the design system's lockfile, and the
    `@next/swc-*` packages are Next's native builds, with no public parsing API.
  - TypeScript's `createSourceFile` (as JS) parses all 39 chunks of the export (782 KB) with no
    syntactic error (`getSyntacticDiagnostics`), in 1.7 s, plus 0.3 s for the diagnostics. The
    whole check takes 2.4 s.
  - The six repository routes the bundles hold today are each the last argument of
    `"".concat(d, "…")` (`layout-*.js`: `desktopSource`, `specs`, `connectorSpec`,
    `designSystem`, `plan`, `agents`). A rule failing every `.concat(` argument would fail all
    six, so a join's last operand is whole when the join's own value is.
- **A strict rule, not a model of the browser (Fact 14, review 6322209546):** each of three
  rounds found one more way the browser reads a link on past where the check's model said it
  ended (a join after a trailing LF, U+FEFF, an `href`'s LF or space, an entity decoded before
  the end was found, an SVG read as prose). So the check stops modelling it: a GitHub link must
  read plainly over a small alphabet to an end of its kind of text, found in the raw text, or
  it fails. Today's export reads plainly but for the clone command, fixed at its source.
- **Market leaders** check what the build writes, against the tree:
  - Docusaurus: "The broken links detection is only available for a production build", and "By
    default, it throws an error, to ensure you never ship any broken link"
    (https://docusaurus.io/docs/api/docusaurus-config, read 2026-12-13).
  - lychee checks built HTML offline (https://github.com/lycheeverse/lychee, read 2026-12-13).
    Its `--remap` to local files was weighed and not taken: it reads the working tree, so
    `out/` and `node_modules/` count as held, and it states no failure for a remote link it
    does not fetch.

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
   static and keeps its two; the check holds them to the record (decision 3). The fine print
   prints its three canonical surfaces alike from `SITE`, each without its scheme.
3. **The check reads what ships** (`WebSite/site-react/scripts/repo-links.mjs`, run as `npm run
   check:links` after the build). It reads every file of the static export (`out/`).
   - **What must hold:** each link into `platform_repo` (read from `lib/legal-info.json`) names
     main and a path git's index holds (`git ls-files --cached`), on a route that names a path
     (`tree`, `blob`, `raw`, `edit`, `commits`, `blame`, or the raw host with or without
     `refs/heads`). The two routes that name no path (`pull/<n>`,
     `releases/download/<tag>/<asset>`) are left alone; any other route, no ref or another ref
     fails. A link written as this repository's that the parser takes elsewhere
     (`…/TinyAssets/../name/…`) fails as leaving it. Another GitHub repository named outside a
     script's literal fails; a script's others are its packages' (core-js's licence).
   - **One reader per kind of file, by extension (`READERS`, in `textsOf`):**
     - markup (`.html`, `.svg`, `.xml`): its markup raw, no entity decoded, with its scripts'
       bodies cut out; each JSON-LD script's strings, each other script's literals, and its
       inline payload (`self.__next_f.push([1, s])`, joined and read as rows) as values;
     - a bundle (`.js`, `.mjs`): its string literals and template texts, as TypeScript (the
       site's devDependency) decodes them;
     - a payload (`index.txt`, by name): Next's rows, each a hex id and `:`, then a `T` row's
       length in bytes and its text, or the row's tag letters and JSON up to its newline;
     - JSON (`.json`, `.webmanifest`): every string and every object's key, which a page may
       render;
     - a plain file (`.txt`): as it is;
     - an image or a font (`.png`, `.ico` and the like): no text.
     A value that is itself a JSON text (`{` or `[` first, and it parses) is read as its
     strings, so the layout's JSON-LD in the payload is read. Any other extension, or none, has
     no reader: the file fails where it names GitHub or the repository, spelled as the backstop
     spells (today CSS, `CNAME`, `.nojekyll` and `.well-known/openai-apps-challenge`, which name
     neither). A script, JSON or payload row that does not parse fails.
   - **Links are found broadly:** any authority after `//`, with or without `http:` or `https:`,
     and a GitHub host (`github.com`, `www.github.com`, `raw.githubusercontent.com`) written
     with no scheme, in any case, up to whitespace or a mark (`"`, a backtick, `<`, `>`); and a
     route standing apart from the host, as a bundle joins one: a value whose first segment,
     after an optional `/` or `\`, is one of GitHub's repository routes (`ROUTES`) with a `/` or
     `\` beside it (`"".concat(d, "/tree/main/x")`, `{path: "tree/main/x"}` rendered as
     `` `${SITE.repo}/${doc.path}` ``). A bare route word (`"search"`) is no link, and the site
     names none of its own pages as a route.
   - **One strict rule holds every GitHub link (`PLAIN`, `CHARACTERS`):** a link whose host the
     URL standard's parser makes GitHub's, whatever repository it names, holds past its scheme
     and `//` only ASCII letters, digits and `-._~/?#=` (`CHARACTERS.LINK`), and ends where
     they do: at its text's end, or at an end of its kind of text (`CHARACTERS.ENDS`):
     - markup: a link a `"` opens is an attribute's value, which an HTML parser ends only at
       its closing `"`; any other link in markup is an element's text, which ends only at a
       tag's `<`;
     - a plain file: a space or a line feed, where prose ends a URL;
     - a value: nothing short of its text's end.
     A link that stops anywhere else fails as "the check cannot read where it ends": an entity
     (`&quot;`, `&#60;`), `%xx`, a backslash, a port or a user (`:`, `@`), any other mark,
     whitespace, control or non-ASCII character, closing `,` or `)`, wherever it stands and
     whatever follows. The ends are found in the raw text, before anything is decoded. The check
     does not model how a browser reads on past a stop: it reads what is plain and refuses the
     rest. A `.` is the path's, so `See …/docs/x.` fails as `main holds no docs/x.`. Every
     GitHub link is held, not this organisation's alone: a link that stops inside its owner
     (`github.com/Tiny`, a line feed, `Assets/TinyAssets/…`) names no repository of this
     organisation, while the browser reads it on into this one.
   - **Built in the browser (`joinedAfter`):** a script's literal whose GitHub link runs to its
     end, where the script joins more after it, fails as built in the browser, whichever
     repository it names. A template's head or middle is followed by its `${`. Otherwise the
     literal's value (a tail's template's) is followed up through parentheses, a `?:` branch,
     an operand of `||`, `&&` or `??`, and the comma's last operand. More is joined after it
     when it is the left operand of `+` or `+=`, the object of a `.concat(` call with
     arguments, a `.concat(` argument other than the last, or a template's substitution with
     text or another substitution after it. As the right operand of `+` or `+=`, the last
     `.concat(` argument, the object of a `.concat()` with none, or a template's last
     substitution, the join's own value is followed in turn. Any other parent takes the value as
     it is, so the text is whole: `"".concat(d, "/tree/main/x")` reads as `x`, while
     `"".concat(d, "/tree/main/openspec", tail)` fails though main holds `openspec`, as does a
     ref joined on (`"".concat(d, "/tree/").concat(r, "/x")`).
   - **A plain link is read where the parser takes it (`reached`):** in one parse, GitHub's host
     (its case mapped), `.` and `..` resolved (`docs/gone/../x` reads as `docs/x`), no query or
     fragment. The repository is the first two segments of that path, compared without case,
     and the rest is held to the tree, so a `..` neither leaves the repository unseen nor
     brings another's link in unread: another repository's
     `github.com/vercel/next.js/../../TinyAssets/TinyAssets/blob/main/gone.md` is held to the
     tree.
   - **A backstop (`spelled`, `UNSEEN`):** whatever is left of a text once each GitHub link is
     set aside through its path (its query and fragment stay) fails where it names a GitHub
     host (as a host, not `api.github.com`) or the repository, spelled as the browser and
     GitHub may read it: markup's entities decoded (numeric ones and the five React writes),
     tabs, CRs and LFs dropped, `%xx` decoded, NFKC, default-ignorable characters dropped,
     ideographic full stops made dots, lowercased. So `github%2Ecom/…`, `git\nhub.com/…`, a
     full-width host, `github&#46;com/…` in markup, `codeload.github.com/TinyAssets/TinyAssets/…`,
     another host's `?u=https://github.com/TinyAssets/TinyAssets` and GitHub's own
     `login?return_to=/TinyAssets/TinyAssets/…` each fail.
   - **Today's export:** 114 files; 294 links read (284 in pages and payloads, 10 in bundles),
     9 of them route texts in the bundles; none refused, each held; the backstop finds nothing.
     Its 296 GitHub links (core-js's two licence literals besides) end at an attribute's
     closing `"` (40), an element's `<` (2: the fine print's repository and the developers
     page's clone command), a line feed in `llms.txt` (2), and their text's end (250 values and
     the 2 literals, none joined after). The clone command's URL shared its string with its
     next line, so it stopped at that line feed; the developers page writes it as its own
     child, which React ends with `<!-- -->` in the markup and as its own string in the
     payload.
   - **Where the rule ends:**
     - it reads literals and the joins the bundle's syntax writes. A value handed to a
       function, put in an array, stored in a variable or made an object's property is taken as
       it is: `u(d, "/tree/main/x")` and `[d, "/tree/main/x", tail].join("")` read as `x`; all
       six of today's links are property values (`s={specs:"".concat(d, "/tree/main/…")}`), so a
       client's `SITE.specs + "/" + slug` reads as the specs folder; a route whose kind is in no
       text (`d + "/" + kind + "/main/x"`), or stands alone with no `/` beside it
       (`[d, "tree", "main", x].join("/")`), is not read;
     - the decoding knows Next's payload: its row format and the push that carries it inline.
       A change to the row format fails, as a row that does not parse. A renamed `__next_f`
       leaves its strings as script literals, whose row escapes then refuse a link;
     - the backstop does not read a host the parser maps to GitHub's only through a form its
       spelling does not undo, written with no `//` (an IP address, at which GitHub serves no
       repository), an owner or name GitHub might fold that NFKC and case do not, or a named
       entity other than React's five;
     - a route client code fetches is not in the export, and a bundle's comments are not read,
       as no page shows them.
   - **Tests:** a reference model writes the rule by hand, its alphabet and each kind's ends, and
     takes the path from Node's `URL`. Every end of up to four characters, over an alphabet
     derived from `CHARACTERS` and three characters outside it (`x`, `&`, `\`), after a link to
     `docs` in a payload value, an attribute, an element's text and a plain file, must read as
     the model does (88,741 ends); every ASCII character and five others, in six places,
     must read as the model says and as one of that alphabet's. Each change to
     `CHARACTERS.LINK` or `CHARACTERS.ENDS`, each character added and each removed, fails a test
     (323 of 323: a character of the alphabet is no candidate for an end, since a link's run
     takes it).
   - **Where it runs:**
     - in the `site` job on every PR (decision 4), on today's tree, after the site's tests;
     - in the dry run's checks job after the manifest is applied (`git rm`/`git mv`, so the
       index is the cutover's tree): the build and the check, not the site's tests, on the
       site's Node 20 and caches.
     A link names main, which is today's tree until the cutover merges and the cutover's tree
     after, while a published site keeps linking it until its next deploy, so a link must hold
     in both.
   - **The source-text guard, its refusal cases and its mutations are gone:** nothing it did is
     left that the export cannot show. `site.ts` writes its `repo` field as the shorthand
     again.
4. **The site's tests and build run on every PR** (`untangle/site-leg`, brought forward because
   the check needs the export):
   - Job `site` in `tests.yml` builds as `deploy-site-react` does, on its Node 20: the design
     system, then the site's `npm ci`, `npm test`, `npm run build` and `npm run check:links`.
   - It is required through `required-tests`' needs and its lasting gate step, pinned by
     `ci/guards/legs.test.ts` (every event, no condition, `SITE_RESULT` read) and
     `required-checks.test.ts` (the gate needs it, and its watchdog fits).
   - Watchdogs at about 6 x the slowest measured run: `site` 6 minutes, from the deploy's
     build at 59 s at its slowest; the dry run's checks job 11 to 18 minutes, from its first
     run with the site, 175 s (job 151085157256). Its chain is 18 + 5, within the queue's 35.
   - The manifest's `tests.yml` edit names neither, so `site` and its needs line stay at the
     cutover, and the dry-run steps go with their job.
5. **`rules.ts` owes nothing**, and the manifest's edit of it is exact: its docstring's last three
   lines, the manifest's guard and the window's gate, are whole lines the edit cuts. The `anchors`
   mark goes, so the gate counts one anchored entry fewer (92). The gate now refuses on
   `commitments-owed` and `manifest-anchored` alone.
6. **Copy left for the cutover:** the developers page's seven-handle table and Python source path
   describe the old stack, true of what serves `/mcp` until `routes`. `tasks.md`'s site line,
   the site-at-the-cutover PR's, now names them.
7. **The shared logs read as built:** `manifest-content.md`'s note on the site's links and its
   window line, and `window-owed-check.md`'s finding. `manifest-content.md`'s
   `untangle/manifest-apply-ci` line named `rules.ts`' anchored edit, made exact here, so it is
   closed as re-scoped and the rest owed anew to the same branch.

## Retro-check (Fact 17), open PRs read 2026-12-13

#6085, #6082, #6080, #6079, #6077, #6076, #6075, #6074, #6072, #6069 and #6068 touch `tasks.md`
(none at Step 5's site line); #6085, #6072 and #6069 touch `cutover.json` (none at the
`tests.yml` or `rules.ts` entry). None touches `WebSite/`, `tests.yml`, `ci/guards/rules.ts`,
`legs.test.ts` or `required-checks.test.ts`, so either order merges. #6034, #5692 and #5343
touch none of these files. No commitments row changes state.

## Owed

- [x] A pull-request job runs the site's tests and build (`npm test`, `npm run build` in
  `WebSite/site-react`), required through `required-tests` with its pins
  (`ci/guards/legs.test.ts`, `required-checks.test.ts`) and the manifest's `tests.yml` edit:
  today they run only at the deploy, after a merge, so a site change merges untested
  (`untangle/site-leg`). Done here (decision 4).
