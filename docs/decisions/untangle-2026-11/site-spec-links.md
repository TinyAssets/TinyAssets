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
   check:links` after the build). It reads every file of the static export (`out/`): pages,
   payloads, text and bundles.
   - **What must hold:** each link into `platform_repo` (read from `lib/legal-info.json`) that
     names a path of main (`tree`, `blob`, `raw`, `edit`, `commits`, `blame`, or the raw host
     with or without `refs/heads`) names a path git's index holds (`git ls-files --cached`). A
     link is read however it is written: with or without a scheme or `www.`, and with any query,
     fragment or `%xx`. It stops only at whitespace, `"`, a backtick, `<`, `>` or `${`, and is
     read on from there to where it ends (below). Every other character, `docs/a(1).md`'s
     brackets or a `'`, `,` or `;`, is part of the path held to the tree (review 6320687609),
     save closing punctuation (`.`, `,`, `:`, `;`, `!`) at the end of a link in a plain file,
     where it ends a sentence; in a page's markup and in a value it is the path's, so
     `AGENTS.md.` in a payload or an `href` fails as `main holds no AGENTS.md.` (reviews
     6321190514 and 6322024572). A link is read where the URL standard's parser (Node's `URL`)
     takes the browser, whole and in one parse (`reached`): no query or fragment, `.` and `..`
     resolved (`docs/gone/../x` reads as `docs/x`), `%xx` decoded. The repository it names is
     the first two segments of that path, compared without case, and the path after them is held
     to the tree. So a link written as this repository's that the browser takes elsewhere
     (`…/TinyAssets/../name/…`, `…/%2e%2e/name/…`) fails as "it leaves the repository", and
     another repository's link that the browser takes into this one
     (`github.com/vercel/next.js/../../TinyAssets/TinyAssets/blob/main/gone.md`, in a bundle
     too) is held to the tree (review 6321356073).
   - **Links are found broadly, and their host is the parser's (review 6321448021):** a text
     matcher missed `https://GitHub.com/…`, `https://github.com:443/…` and
     `https://github%2Ecom/…`, each a link the browser follows. So the check finds every
     authority after `//`, with or without `http:` or `https:` in any case, and every GitHub
     host written with no scheme in any case, and reads each with the parser: its `host`
     (lowercased, percent-decoded, IDNA-mapped, the scheme's default port dropped) must be
     `github.com`, `www.github.com` or `raw.githubusercontent.com`, and host, repository and
     path all come from that one parse. A link the parser refuses or takes to another host is
     not GitHub's.
   - **A backstop fails what names GitHub or the repository outside every link (`spelled`,
     `UNSEEN`):** whatever is left of a text once each GitHub link read is set aside through
     the end of its path (its query and fragment stay, review 6321632533) is spelled as the
     browser and GitHub may read a host or a name in it, and fails where it
     names a GitHub host (as a host, not `api.github.com`) or the repository. The spelling
     follows what the parser accepts, from the URL standard and UTS 46: tabs, CRs and LFs
     dropped (the parser drops them anywhere), `%xx` decoded, NFKC (full-width forms),
     default-ignorable characters dropped (UTS 46 maps a soft hyphen or a zero-width space to
     nothing), the ideographic full stops it maps to `.` made dots, and lowercased (a host's
     case, and GitHub's for owner and name). So `github%2Ecom/…` with no scheme,
     `git\nhub.com/…`, `github.com:8443/…`, `github.com./…`, a full-width or soft-hyphened host
     written with no scheme, `codeload.github.com/TinyAssets/TinyAssets/…`, a redirect's
     `?u=https://github.com/TinyAssets/TinyAssets` on another host or GitHub's own
     (`https://github.com/login?return_to=/TinyAssets/TinyAssets/…`, whose sign-in takes the
     browser there), and `TinyAssets%2fTinyAssets` in prose each fail as naming GitHub or the
     repository outside any link the check reads. Today's export names neither outside its
     links: every mention is one of the 294 links or the core-js licence's. Where it ends: a
     host the parser maps to GitHub's only through a form this spelling does not undo, written
     with no `//` (an IP address, which GitHub does not serve a repository at), and an owner or
     name GitHub might fold that NFKC and case do not, are not read. A link with `//` gets the
     parser's own mapping. What a link stops before and the browser reads on with (a tab, CR
     or LF before the repository's name or route) is not left to the spelling, which sees only
     the half after the stop: every GitHub link is read on to where it ends, below. A page's
     markup ends a link only where an HTML parser ends an attribute's value or a tag, and a
     plain file at a space or a line feed, where a reader ends a URL in prose.
   - **One decoding step, then a refusal where it cannot read an end (`textsOf`, reviews
     6320726985 and 6320797007, and the review of `5d1f11698`):** every file is first decoded by
     its syntax, so no escape is left in what is read and no rule holds an exception for one:
     - a bundle: its string literals and template texts, as TypeScript decodes them;
     - a page: its markup with its scripts' bodies cut out and its entities decoded (`&amp;`,
       `&lt;`, `&gt;`, `&quot;`, `&apos;` and numeric ones; React writes no other); each
       JSON-LD script's strings; each other script's literals, except the strings of its
       payload, `self.__next_f.push([1, s])`, which are joined and read as payload rows;
     - a payload (`index.txt`, chosen by name, the page's own payload beside it, and a page's
       inline payload): Next's rows, each a hex id and `:`, then a `T` row's length in bytes,
       `,` and its raw text, or the row's tag letters (`I`, `HL`) and JSON up to its newline,
       whose strings are read;
     - a JSON file (`.json`, `.webmanifest`): its strings. A JSON value's strings are every
       string in it and every object's key, since a page may render a key (`Object.entries`),
       so a link held only as a key is read too (review 6321004753);
     - any other file (`llms.txt`, `robots.txt`, `sitemap.xml`, CSS) as it is, one plain
       text. Each text is of one kind, decided in one place (`textsOf`) by the file's name
       alone: a page's markup (`.html`), a plain file's text (any file that is no bundle,
       page, payload or JSON file), or a value (every other text);
     - a value that is itself a JSON text (`{` or `[` first, after whitespace, and it parses)
       is read as its strings, each in turn, so JSON in JSON decodes too. The payload holds the
       layout's JSON-LD as one such string (its `dangerouslySetInnerHTML`). The syntax is
       guessed from the content; a JSON-looking value that does not parse stays one text,
       read again as the browser reads it (below), so a misparse fails rather than passes.
     Then each backslash in each text is the `/` the browser reads it as (the URL standard
     reads `\` as `/` in a special scheme's path): a page's `docs\new.md`, in its markup or
     its payload's `docs\\new.md`, reads as `docs/new.md`, and a bundle's
     `{path: "tree\\main\\x"}` as the route `tree/main/x`. A clone command's `.git\ncd` in a
     payload is a newline once decoded, so the link stops at `.git`, and the browser reads it
     on to `TinyAssets.gitcd`, another repository, which is why it passes (below).
   - **A link is read on to where it ends, and only an allowlist ends it (`readTo`, reviews
     6321632533, 6321843352 and 6322024572):** past where a link stops, the browser drops every
     tab, CR and LF from a URL and reads on, and percent-encodes every other character into the
     path (a value's `${` is plain text). So the check reads each GitHub link on as the browser
     does, from its start to where it ends: its text's end, or the first character that the
     check lets end a link short of it in that kind of text, an allowlist and nothing else
     (`MARKUP_ENDS`, `TEXT_ENDS`, `VALUE_ENDS`), each with its reason:
     - in a page's markup: a quote, `<` and `>`, where an HTML parser ends an attribute's value
       or a tag. It keeps a space or a line feed inside an `href`, and the browser reads on
       past them, so they end nothing there. That matters where an `href` stands in the markup
       alone: a client component's prerendered link, whose payload props hold no `href` and
       whose bundle holds only parts (`[SITE.repo, "tree/main/docs\n", "gone.md"].join("/")`
       reads `docs` in the bundle and is refused in the markup). On today's export the GitHub
       links read in markup end at a quote (40), `<` (1) and a line feed (1: the clone command
       in the developers page's `<code>`, which reads on to another repository);
     - in a plain file: a space and a line feed, where a reader ends a URL in prose (GFM's
       autolinks end at whitespace). `llms.txt`'s two links end at a line feed;
     - in a value: a space alone, as prose ends a URL. On today's export the GitHub links read
       in values run to their text's end (239 in pages and payloads, 11 in bundles, none
       joined after), save the clone command's two, which stop at a line feed and read on to
       another repository (below).
     A tab, CR, LF (in markup and in a value), a space (in markup), a mark, a no-break or
     zero-width space (U+FEFF, which JavaScript's `\s` counts as whitespace though no prose
     breaks words with it) or any other character is no end: the browser reads on past it.
     Then:
     - a link the browser reads to its script literal's end, where the script joins more
       after it (`joinedAfter`), fails as built in the browser, whichever repository it
       names: `"".concat(d,"/tree/main/openspec\n").concat(tail)`, a template broken across
       lines before its `${tail}`, `"…/tree/main/openspec\n"+tail` and
       `"/tree/main/openspec\""+tail` each fail so, as do the parts of
       `"https://github.com/TinyAssets/"+"Tiny"+"Assets/…"`. The text's end is a link's end
       only where nothing is joined after it;
     - a link whose reading asks this repository's tree for other than the link does (another
       path, route or ref, or anything where the link asked nothing) fails as "the check
       cannot read where it ends", wherever it stopped: after its path (`docs\n/gone.md`,
       `docs"/gone.md`, `docs${x}/gone.md`, `docs\ufeff/gone.md`), before its route
       (`TinyAssets\n/tree/main/gone.md`) or inside its repository's name
       (`TinyAssets/\tTinyAssets/…`). A reading of another repository, or of none, asks
       nothing;
     - a link the browser reads on to the same ask reads as it stops: the clone command's
       `.git\ncd` reads `TinyAssets.gitcd`, another repository, as the link's root asks
       nothing; a value's `docs\n` at its text's end, where the parser drops the LF, and
       `docs\n?x` read as `docs`.
     The rule replaces `READS_ON` and then a reading that ran to "other whitespace" less a run
     of marks before the text's end: each named the characters that end a link, and each missed
     one (a join after the text's end, U+FEFF). An allowlist fails closed: a character the check
     has no reason to end a link at is read on. Adding any one character to any of the three
     sets fails a test: each ASCII character and five others (a no-break space, U+2028, U+FEFF,
     `é`, U+3000) added to each set in turn, 390 of 393 mutants (the model's guard alone fails
     381, the whole test file `#`, `?` and U+3000 too), save a backslash in each set, an
     equivalent mutant, since the decoding makes every backslash `/` before any link is read.
   - **A reference model holds the rules (reviews 6321122691, 6321190514 and 6322024572):** a
     test writes the check's own prose rules by hand (where a link stops, the characters that
     end it in each kind of text, a plain file's closing punctuation) and takes both paths from
     the URL standard's parser, Node's `URL`. Every end of up to four characters after a link to
     `docs`, in a value, in a page's markup and in a plain file, must read as the model does.
     Its alphabet is derived, not chosen: every character of the check's exported sets
     (`CHARACTERS`: marks, `${`, closing punctuation and the three sets of ends), the parser's
     own path characters (`/`, `\`, `.`, `?`, `#`, `%`, its path percent-encode set, a C0
     control, which it strips from a URL's ends, and tab, CR and LF, which it drops), a no-break
     space for other whitespace, a line tabulation for whitespace the parser strips from a URL's
     ends (the guard found it reading as no other character once the ends were an allowlist),
     and `x` for every other character: 25 characters, over 406,901 ends, in about 15 s. A
     second test guards the alphabet: every ASCII character, and a no-break space, U+2028,
     U+FEFF and `é`, must read in six places as the model says and as some character of the
     alphabet does, so a character the check comes to read differently fails until the alphabet
     and the model hold it. Climbing out of a repository takes more than four characters, so a
     third test reads 240 links that climb one to four levels (`..`, `%2e%2e`, `.%2e`, `%2E.`)
     from this repository's root, from `tree/main/docs` and from another repository, back into
     this one, another, `owner/name` or one segment: each reads as its URL resolved by Node's
     `URL` does, or leaves the repository. A fourth test writes a link's host 14 ways (cases,
     ports 443 and 8443, `%2E`, `%68`, a trailing dot, full-width, a soft hyphen, an ideographic
     full stop, a newline) after five schemes (`https://`, `HTTPS://`, `http://`, `//`, none),
     before a path that names the repository only once resolved: each reads as the parser's host
     says, or fails at the backstop.
     On today's export the check reads 294 links (284 in pages and payloads, 10 in bundles),
     as before; none is refused, and each holds.
   - **Why it reads them all:** the export prerenders every page, so a page's links stand there
     as full URLs whatever the source forwarded them through (an import of the record, a prop,
     an object, a spread). A bundle holds the parts of a link a page builds in the browser.
     Every decoded text is read alike: the repository written out, and a text whose first
     segment, after an optional `/`, is one of GitHub's repository routes (`ROUTES`: `TREE`'s,
     `pull`, `releases`, `wiki`, `issues` and the rest) with a `/` before or after it, with or
     without a ref. That is how a compiled template leaves a route
     (`"".concat(d, "/tree/main/x")`), and how a value the browser joins after a `/` holds one
     (`{path: "tree/main/x"}` rendered as `` `${SITE.repo}/${doc.path}` ``, review
     6320726985), in a bundle or as a prop in a page's payload. A page's markup and a plain
     file are one text each, which starts with no route. Each route is read alike: it fails
     when a script joins more after its literal, and is otherwise held to the tree. So the
     site names none of its own pages so. On today's export the rule accepts 9 texts, all in
     the bundles and with their `/`, and each holds; no payload string starts with a route;
     the bundles' 12 bare route words (`"search"` seven times, `"find"`, `"blob"` twice each,
     `"activity"`) are values such as an input's type, and would each fail falsely if read.
   - **What fails loudly (Fact 8):**
     - a bundle's link that runs to the end of its text when the bundle joins more after that
       text (`joinedAfter`):
       - a template's head or middle is followed by its `${`;
       - otherwise the text's value (a tail's template's) is followed up through parentheses,
         a `?:` branch, an operand of `||`, `&&` or `??`, and the comma's last operand. More is
         joined after it when it is the left operand of `+` or `+=`, the object of a
         `.concat(` call with arguments, a `.concat(` argument other than the last, or a
         template's substitution with text or another substitution after it. As the right
         operand of `+` or `+=`, the last `.concat(` argument, the object of a `.concat()`
         with none, or a template's last substitution, the join's own value is followed in
         turn. Any other parent takes the value as it is, so the text is whole;
       - so `"".concat(d, "/tree/main/openspec", tail)` and
         `"".concat(d, "/tree/main/openspec")+tail` fail, though main holds `openspec`, while
         `"".concat(d, "/tree/main/x")` reads as `x` and `"".concat(d, "/tree/main")` as the
         root. A link that ends before its text does, at a space, is whole whatever follows
         the text; one that stops before its text's end at anything else (a tab, CR, LF or
         mark) and that the browser reads on to the text's end fails as built in the browser
         when the script joins more after it (above);
     - a file it cannot decode: a script that does not parse, JSON that does not parse, or a
       payload row that does not (no hex id and `:`, or a `T` row longer than the payload);
     - a link the browser reads on past its stop to ask otherwise of the tree (above);
     - each link it reads, in a page or a bundle, that names no ref (`"".concat(d, "/tree")`),
       a ref other than main, or a route other than `TREE`'s and the two that name no path
       (`pull/<n>`, `releases/download/<tag>/<asset>`), such as `"".concat(d, "/wiki/Home")`;
       a ref the bundle joins on (`"".concat(d, "/tree/").concat(r, "/x")`) fails as built in
       the browser;
     - a GitHub repository other than `platform_repo` named outside a script's literal (a
       script's others are its packages', such as core-js's licence);
     - a `platform_repo` that is no GitHub repository's URL;
     - an export that links the repository nowhere.
   - **Where the rule ends:** it reads literals and the joins the bundle's syntax writes. A
     value handed to a function, put in an array, stored in a variable or made an object's
     property is taken as it is, since what the program later does with it happens when it
     runs:
     - `u(d, "/tree/main/x")` and `[d, "/tree/main/x", tail].join("")` read as `x`;
     - all six of today's links are property values (`s={specs:"".concat(d, "/tree/main/…")}`),
       so a client's `SITE.specs + "/" + slug` reads as the specs folder;
     - a route whose kind is in no text (`d + "/" + kind + "/main/x"`), or stands alone with
       no `/` beside it (`[d, "tree", "main", x].join("/")`), is not read;
     - the decoding knows Next's payload: its row format and the `self.__next_f.push([1, s])`
       that carries it inline. A change to the row format fails the check, as a row that does
       not parse. A renamed `__next_f` leaves its strings decoded once, as other script
       literals; each row escape left in them reads as a `/` and more in the path (`\n` as
       `/n`), so a link there reads as the browser's or fails, and `index.txt` is still read
       as rows. Neither passes silently;
     - in a value, a link followed by a space (`docs /gone.md`) reads as it stops, though the
       browser would encode the space and read on: values are often prose, which ends a URL
       at a space, and refusing there would fail them. That space is the only character a
       value's link ends at short of its text's end. A value's link the browser reads on to
       another repository, or to the same ask, reads as it stops (the clone command's
       `.git\ncd`, `docs\n?x`);
     - in a plain file, closing punctuation at a link's end reads as the end of a sentence,
       not the path, though the browser would follow it. No link on today's export ends in
       closing punctuation;
     - a value's JSON is guessed from its content, and a JSON-looking value that does not parse
       falls back to the browser's reading, where a link the browser reads on to ask otherwise
       fails;
     - a link with no scheme is read only where it spells a GitHub host as such; any other
       spelling with no `//` (`github%2Ecom/…`, a full-width host) is left to the backstop,
       which fails it, rather than read as a link a page's browser would not follow;
     - a page's markup is read as its attributes are: a link in an element's text is read on
       to the next quote, `<` or `>`, so one followed by a space and more prose in the same
       element is refused or read as another repository's; today's markup holds none. A
       server-rendered `href` is read in the markup and in its page's payload, a client
       component's in the markup alone, and each is refused where the browser reads on
       (`` href={`${SITE.repo}/tree/main/docs\n/gone.md`} `` in both);
     - a plain file (`llms.txt`, written by hand) is read as prose, where a space or a line
       feed ends a link and closing punctuation a sentence.
     A route client code fetches is not in the export, and a bundle's comments are not read,
     as no page shows them. No client component builds a repository link today.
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
