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
- **The builder's strings, not a reading of URLs (Fact 14, review 6322497658):** reading where
  a link starts and ends in any text stayed one state short of the browser (a value's LF, an
  entity decoded first, an SVG read as prose, a route after a dot segment, `<` in an unquoted
  attribute). The site already builds every repository link in `lib/site.ts`. A survey of the
  export found every mention of the repository, GitHub or a tree route inside an exact
  occurrence of one of its strings, or of a bundle's part of one, between quotes, a tag's `>`
  and `<`, or prose's whitespace, save core-js's two links and three strings pages built
  themselves, which move into `SITE`. So the check allows those strings and refuses the rest.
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
2. **One repository URL, one builder:** `repo` is the legal record's `platform_repo` (its
   docstring says so), as `contact` is its `contact`. `SITE` makes every string the site prints
   that names the repository: its links, the licence link (`license`, for the legal page and
   `layout.tsx`), the developers page's clone command (`clone`, printed whole as its own child)
   and the fine print's three canonical surfaces, each without its scheme (`surfaces`). The URL's
   twelve copies in the site's sources become the legal record's one. `llms.txt` is static and
   keeps its two, which must equal strings `SITE` makes (decision 3).
3. **The check allows only the builder's strings** (`WebSite/site-react/scripts/repo-links.mjs`,
   run as `npm run check:links` after the build).
   - **What it guards against:** the check holds the site's own builders' output to the tree.
     It reads each text through the encodings a script, a stylesheet and a parser decode
     (`spellings`), and refuses what markup holds that it does not read (another reference,
     script form or encoding) rather than decoding it, so a form the export does not hold fails
     instead of being read.
   - **The builder's strings:** the check loads `SITE` through the site's own TypeScript
     (`builderStrings`; an import from outside `lib/` fails) and takes each of its strings that
     names the repository in any spelling. Each is the repository's URL, or that URL without
     its scheme, after nothing or `git clone `, followed by nothing, `.git`, `/pull/<n>`,
     `/releases/download/<tag>/<asset>`, or a route that names a path (`blob`, `tree`, `raw`,
     `edit`, `commits`, `blame`) on main and a plain path (letters, digits and `-._~`, no `.` or
     `..` segment) that git's index holds (`git ls-files --cached`), and names the repository
     once in every spelling (`spellings`, below). Any other string naming the repository fails
     as unreadable, and a path main does not hold fails. A link's part after
     the URL is allowed too, as the minifier writes it apart (`"".concat(d, "/tree/main/x")`).
     core-js's two GitHub links, which Next's polyfills bundle, are allowed exactly
     (`THIRD_PARTY`); its next version fails, with a message naming `THIRD_PARTY` as the place
     for a bundled package's own link.
   - **Where they count (`PAIRS`):** every file of the static export (`out/`) is its raw text. An
     allowed string counts only where it stands exactly between a pair:
     - a quote with the same run of backslashes before it on both sides: an attribute, JSON, a
       script's string, and the inline payload's `\"…\"` and its JSON-LD's `\\\"…\\\"`;
     - a tag's `>` before it and `<` after it: an element's text, which React writes whole for a
       child of its own and ends with `<!-- -->` before the next;
     - in a plain text file (`.txt`, but a payload's `index.txt`), the file's start, a space or a
       line feed before it, and a line feed, a space or the file's end after it.
     Each opener stands right before the string, so where it delimits nothing (a single-quoted
     or unquoted attribute, a script's single-quoted string), the value starts with it and does
     not reach GitHub. Whitespace counts only in prose: the URL parser strips a leading space and
     drops an LF inside.
   - **Nothing else names the repository:** outside those occurrences no file names the repository
     (`owner/name`), a GitHub host (`github.com`, `www.github.com`, `raw.githubusercontent.com`,
     standing as a host) or a route that names a path (one of those six words, with a `/` or `\`
     after it and no letter, digit, `_` or `-` before it). Each is looked for in each spelling the
     check reads (`spellings`). A text parts into regions after each quote, backtick, bracket,
     comma, `+`, `!` or `|`: none starts or continues an escape, a reference or `%xx`, each is
     itself after a backslash, and no needle, `MOVES` or script tag holds one, so every decoding
     of a text is its regions' side by side and a needle lies in one region. Whitespace parts
     nothing, so a needle is read across a dropped tab, CR or LF. Each region is read as itself
     and every text that one level of a decoding makes of one already read, round by round, until
     none makes a new one. The decodings are three: script and JSON escapes, each read as a script
     reads it (a code point, a control, a line continuation, and any other character as itself:
     `\h` is `h`); CSS's escapes, as a stylesheet reads them (`\67 ` is `g`); and the references
     `ENTITY` reads (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` and every `;`-closed numeric
     one, past the last code point as U+FFFD). So the order they nest in does not matter: a style
     a bundle sets is a script's string and then CSS (`\\72 aw` is `raw`), and markup a script
     writes into an `srcdoc` is parsed twice (`&amp;#46;` is `.`). The bound is on rounds of
     decoding per region, not on how many texts a file makes: a region still decoding to new
     text after 8 rounds fails as too deeply encoded rather than being read in part. One round
     applies one decoding to the whole region, so within a region the depths of parts read by
     different decodings add up (review 6078zi). Parts of a file encoded apart do not
     multiply. Counting whole-file texts did: a page showing a Windows path in prose and as JSON
     in a code block holds one, two, four and eight backslashes in its markup and payload, and
     read whole it made 62 texts (review 6078zh). Read by region, its deepest region takes 4
     rounds and 14 texts. Today's export's deepest region takes 2 rounds, and its largest 7 texts.
     Each text read is then taken with tabs, CRs and LFs dropped, `%xx` decoded, NFKC,
     default-ignorable characters dropped, ideographic full stops made dots, and lowercased.
     These are not every spelling a browser reads: a numeric reference with no `;` (`&#46`) and
     any other named one (`&period;`) is not decoded, which markup may not hold (below) and a
     script may write (where the rule ends). What is found fails as named "outside lib/site.ts's
     strings". So the check reads no URL: a dot segment, whitespace, an entity, `%xx`, a
     backslash, a port or a user, a quote of another kind, an owner split across texts or a route
     standing apart is no allowed string between a pair, and fails.
   - **Built in the browser (`joinedAfter`):** a script's literal (a bundle's, or one of the scripts
     markup may hold, but JSON: see `SCRIPT`, below) that names one of those, and that the script
     joins more onto, fails, whichever repository it names. Each script is read both ways a browser
     may run it, as a classic script and as a module (`import()` runs any file as one), which read
     `await` apart. A template's head or middle is followed by its `${`. Otherwise the literal's
     value (a tail's template's) is followed up through parentheses, `await`, a `?:` branch, an
     operand of `||`, `&&` or `??`, the comma's last operand and an assignment's right operand (`=`,
     `||=`, `&&=`, `??=`). More is joined after it when it is the left operand of `+` or `+=`, the
     object of a `.concat(` call with arguments, a `.concat(` argument other than the last, a
     template's substitution with text or another substitution after it, or the object of any other
     property read (`"…".replace(/$/, x)`). As the right operand of `+` or `+=`, the last `.concat(`
     argument, the object of a `.concat()` with none, or a template's last substitution, the join's
     own value is followed in turn. Any other parent takes the value as it is. A script that does
     not parse as a classic one fails, as does one holding `<!--` as code, the one place TypeScript
     and a browser read a script apart: a classic script's `<!--` opens a comment to the line's end,
     which TypeScript reads as `<`, `!` and `--` (`"…"<!--x` LF `+"/gone.md"` joins in the browser
     alone); its other comment, `-->` at a line's start, never parses in TypeScript. Today's bundles
     hold no `<!--` as code. An export holding no allowed string fails too.
   - **References React does not write (`UNREAD`):** in a page, an SVG or XML, every `&` that
     does not start one of the five references React writes, in text and attributes alike
     (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#x27;`), fails: every other named reference
     (`&period;`, `&sol;`, `&Tab;`, `&apos;`), every other numeric one (`&#92;`, `&#46;`,
     `&#x2e;`), one with no `;`, another case and a bare `&`. So no reference spells a
     character `spellings` does not decode, and since a script's body may hold no `&` at all
     (below), none reaches a script. Today's markup holds only `&quot;` (20), `&#x27;` (29) and
     `&amp;` (2). Its cost: hand-written markup can use no other reference, numeric ones
     included; none does today.
   - **Scripts only as the build writes them (`SCRIPT`):** the browser finds a script with its
     parser, so markup may hold a script only in the form the site's build writes: in a page,
     `<script` with Next's attributes (`async`, `id`, `noModule`, and `src` only as `/` and a
     `.js` file the export holds, so no other script is fetched and no folder, stylesheet or
     payload runs as one: the host serves a folder's `index.html` to a script's fetch and sends no
     `nosniff`, and a missing file or another spelling of a path fails too) or the JSON-LD's
     `type` (only `application/ld+json`, so that script alone is data and every other is read as a
     script), each double-quoted and each attribute once (in any case: the browser keeps the first
     and drops the rest, so a second `type` could make a running script look like JSON), parted by
     HTML's whitespace, then `>`, a body, and the first `</script>`. The body may open nothing the
     tokenizer reads (`OPENER`): no `&`, and no `<` before `!`, `/`, `?` or an ASCII letter. Such a
     body reads the same as HTML's script data and as an SVG script's text (in which a comment or a
     child element would otherwise drop part of the raw text), so the check reads each such script
     as the browser runs it wherever it stands, inside `<svg>` or out, and tracks no context. Any
     other script tag fails, in the text or any spelling: one with a prefix (`<s:script>`), another
     case, attribute or value, an attribute twice, a closing `</script >`, a body opening a
     reference, tag or comment (`&quot;`, `<!--`, `<g>`), and any script in an SVG or XML file,
     which an XML parser reads. Today's export writes 319 bare scripts (Next's payload), 233 loaders
     with `src` and 27 JSON-LD ones, all in pages, none with an `&` or any `<` in its body, none
     naming an attribute twice; every `src` is a `.js` file the export holds, under
     `/_next/static/chunks/` (29 distinct), and every `type` is `application/ld+json`. Its cost:
     a page can hand-write no other script form, nor a body with such a `<` (`a<b` is written
     `a < b`), and an SVG no script; none does.
   - **Markup that runs, rebases or embeds its links (`MOVES`):** in a page, an SVG or XML, a
     `<base>` element, `xml:base`, an event handler's attribute (`on` and letters, then `=`), an
     `<iframe>`'s `srcdoc`, an XML stylesheet (`<?xml-stylesheet`), a `javascript:` URL or a `data:`
     URL fails outright, in the text or any of its spellings, whatever it names. Each runs, resolves
     or holds a link the pairs cannot see: a handler joins onto an allowed string
     (`onclick='location="…/tree/main/x"+"/gone.md"'`), a `<base>` set to one makes a relative link
     a path of the tree (`<a href="openspec/specs">`), an `srcdoc` attribute is a whole document
     with its own `<base>`, handlers and scripts, a stylesheet transforms the document, and a
     `data:` URL is a whole document, base64 or not. Today's markup has none of the
     seven, so each is refused rather than read. Bundles and payloads are not held to it: React DOM
     holds `<base`, `xml:base`, handlers and `javascript:`, and the bundles 85 `data:` texts.
   - **Each file as a browser decodes it (`textOf`):** every file is read as UTF-8, the charset the
     host names for every text it serves (`text/html`, `text/plain`, `text/css` and
     `application/javascript`, each `charset=utf-8`, checked live) but SVG and XML, which name their
     own. A file of a kind outside `KINDS` fails (an `.xhtml` page would be markup read as prose),
     as does one with a UTF-16 byte order mark, which overrides the host's charset, any text (every
     kind but the images, `.png` and `.ico`) holding a NUL byte, and markup that declares another
     encoding (`<?xml … encoding=`): a browser would read text from its bytes that the check does
     not. A NUL is how UTF-16 or UTF-32 with no byte order mark spells every ASCII character, and
     an SVG's or XML's sniffing reads such bytes in that encoding (`3C 00 3F 00` as UTF-16LE,
     `00 3C 00 3F` as BE), whatever it declares; so the rule fails closed rather than naming each
     encoding. Today's export holds no kind but those `KINDS` names, no byte order mark, no NUL in a
     text, and one declaration, `sitemap.xml`'s UTF-8. Its cost: a new kind of file is named in
     `KINDS` first.
   - **Today's export:** 114 files hold 297 allowed strings between a pair, and nothing else
     names the repository, GitHub or a tree route (with no string allowed, 55 files fail with 491
     findings, each named by a snippet of its region, the same files as before regions); no
     literal naming one is joined after. Of the 297: 147 between plain quotes (135 of `SITE`'s
     strings, 10 of the layout bundle's parts after the URL, core-js's 2), 92 between `\"`, 54
     between `\\\"`, 2 between `>` and `<` (the fine print's surface and the clone command) and
     2 in `llms.txt` between a space and a line feed.
   - **Where the rule ends:**
     - a part joined in the browser onto the URL that names no route of the six
       (`d + "/wiki"`, `d + "/" + kind + "/main/x"`, `[d, "tree", "main", x].join("/")`) is not
       read: no one text spells a path of the tree;
     - `joinedAfter` reads the joins the syntax writes: a value handed to a function, put in an
       array, stored in a variable or made an object's property is taken as it is
       (`[d, "/tree/main/x", tail].join("")`);
     - GitHub's routes that name no path are no needles, since the site has pages named like
       some (`/wiki/`, whose chunk is `app/wiki/page-….js`);
     - a route client code fetches is not in the export;
     - a `<base>`, handler, `srcdoc`, `innerHTML`, `javascript:` or `data:` URL a script makes in
       the browser is not refused, as markup's are (React DOM's own code holds them): the check
       reads what the script's text spells (`spellings`, so a reference `ENTITY` reads that it
       writes is read, in any order up to `ROUNDS` rounds per region, where different decodings'
       depths add up) and fails a literal it joins onto (`joinedAfter`), but not what the made
       element then resolves or runs (a relative link under a `<base>` it sets, a script in an
       `srcdoc`);
     - a reference `ENTITY` does not read, written by a script into `innerHTML` or an `srcdoc`, is
       not decoded: a numeric one with no `;` (`github&#46com`, which HTML decodes) and any other
       named one (`&period;`, `&sol;`); markup itself may hold none (`UNREAD`);
     - a link a script reads from the page and builds on (`a.href + "/x"`, or an element a
       script names by its `id`) is not read: the check reads a script's literals, not what it
       takes from the document;
     - what the host changes in transit is not read: Cloudflare's email obfuscation, which
       writes the export's own `mailto:` address back in the browser.
   - **Tests:** a model of the pairs written by hand. Every opener and closer of up to two
     characters, over the characters `PAIRS` holds and ten others, around an allowed string in a
     page, a payload and a plain file, must count as the model says (58,081 pairs of sides, and
     every run of up to four backslashes before a quote on each side); so must every ASCII character
     and five others as either side. Reviews 6322497658's and 6322825977's cases, every earlier
     round's refused link, each decoding alone and nested under each other (review 6078zg's
     bundle style and `srcdoc` literals among them), a region past the bound, review 6078zh's
     developers page passing and six parts at six depths reading as fewer texts than their 64
     combinations, every join, each of
     `MOVES` and of `UNREAD` in each markup kind and spelling (and none in a bundle, payload or
     prose), each script form the build writes and each it does not (reviews 6078zd's to 6078zg's
     among them: a `src` naming a folder, a `.js.html`, a missing file or another spelling of a
     bundle's path), every escape a script, JSON or a stylesheet reads, each refused kind and
     encoding (UTF-16 with no byte order mark, LE and BE, among them), core-js and the builder's
     grammar each have a case. Each change to `PAIRS` (each character added to a side, each removed,
     the quote replaced) fails a test (662 of 662), as did each of the check's mutations at
     3548b6b5e (156 of 156) and does each of the rules since removed or widened (11 of 11: no
     regions, regions also at whitespace, at `;` or at `:`, no round bound, the `src` hold, each
     decoding, the NUL rule, and the NUL rule taking images).
   - **Where it runs:**
     - in the `site` job on every PR (decision 4), on today's tree, after the site's tests;
     - in the dry run's checks job after the manifest is applied (`git rm`/`git mv`, so the
       index is the cutover's tree): the build and the check, not the site's tests, on the
       site's Node 20 and caches.
     A link names main, which is today's tree until the cutover merges and the cutover's tree
     after, while a published site keeps linking it until its next deploy, so a link must hold
     in both.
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
