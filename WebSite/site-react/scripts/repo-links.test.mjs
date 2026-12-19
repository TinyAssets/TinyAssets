import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { PAIRS, allowedOf, builderStrings, indexHolds, problems, repositoryOf, scan, spellings,
         textOf } from "./repo-links.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = "TinyAssets/TinyAssets";
const URL = `https://github.com/${REPO}`;
const UNMADE = "it names the repository, GitHub or a tree route outside lib/site.ts's strings " +
  "(a bundled package's own link goes in repo-links.mjs's THIRD_PARTY)";
const MOVED = "it runs, rebases or embeds a link in markup (a <base>, xml:base, an on… " +
  "handler, srcdoc, an XML stylesheet, javascript: or data:), which the check does not read";
const UNWRITTEN = "it writes a character reference React does not (only &amp; &lt; &gt; &quot; " +
  "and &#x27; may stand in markup)";
const BUILT = "it goes on with a part built in the browser";
const UNSCRIPTED = "it writes a script the site's build does not (only <script>, with Next's " +
  "attributes each once and its src a .js file of the export, in a page, its body holding no & " +
  "and no < before !, /, ? or a letter)";
/** A builder's strings for the tests, with made-up paths, and the paths main holds of them. */
const STRINGS = [URL, `github.com/${REPO}`, `git clone ${URL}.git`, `${URL}/tree/main/docs`,
                 `${URL}/blob/main/docs/x`, `${URL}/tree/main/openspec`, `${URL}/pull/1`,
                 "https://tinyassets.io"];
const held = (path) => ["docs", "docs/x", "openspec"].includes(path);
const { allowed } = allowedOf(STRINGS, URL, held);
const BUNDLE = "_next/static/chunks/a.js";
/** What a finding names: `unmade`, `built`, `unwritten`, `moved`, `unscripted` or itself. */
const kind = (each) => (each.endsWith(UNMADE) ? "unmade" : each.endsWith(BUILT) ? "built"
  : each.endsWith(UNWRITTEN) ? "unwritten" : each.endsWith(MOVED) ? "moved"
    : each.endsWith(UNSCRIPTED) ? "unscripted" : each);
/** How `code`, the export's file `file`, fails, in an export whose scripts are two bundles. */
const fails = (code, file = "index.html") => [...new Set(scan(file, code, allowed, REPO,
  new Set([BUNDLE, "_next/static/chunks/p.js"])).found.map(kind))];
const PAYLOAD = "developers/index.txt";
/** A payload row of `value`, as Next writes one. */
const row = (id, value) => `${id}:${JSON.stringify(value)}\n`;
/** A page holding `rows` as its inline payload, as Next streams it. */
const pushed = (rows) => `<script>self.__next_f.push(${JSON.stringify([1, rows])})</script>`;

test("loads the strings lib/site.ts makes, and each of those naming the repository holds", () => {
  const strings = builderStrings(resolve(here, "../lib"));
  const url = JSON.parse(readFileSync(resolve(here, "../lib/legal-info.json"), "utf8"))
    .platform_repo;
  for (const each of [url, `git clone ${url}.git`, `${url}/blob/main/LICENSE`,
                      url.replace("https://", ""), "https://tinyassets.io/mcp"]) {
    assert.ok(strings.includes(each), each);
  }
  const real = allowedOf(strings, url, indexHolds(resolve(here, "../../..")));
  assert.deepEqual(real.found, []);
  assert.ok(real.allowed.includes("/tree/main/desktop-app"));
});

test("loads SITE's strings at any depth, through lib/'s own modules only", () => {
  const lib = resolve(here, `.probe-lib-${process.pid}`);
  mkdirSync(lib);
  try {
    writeFileSync(resolve(lib, "more.ts"), 'export const a: string = "y";');
    writeFileSync(resolve(lib, "site.ts"), 'import { a } from "./more";\n' +
                  "export const SITE = { a, b: { c: [`${a}/x`, 2] } } as const;");
    assert.deepEqual(builderStrings(lib), ["y", "y/x"]);
    for (const from of ["../more", "react", "./more/../../x"]) {
      writeFileSync(resolve(lib, "site.ts"),
                    `import x from "${from}";\nexport const SITE = { x };`);
      assert.throws(() => builderStrings(lib), /outside lib\//, from);
    }
  } finally {
    rmSync(lib, { recursive: true });
  }
});

test("holds each builder string to a route the check reads and a path main holds", () => {
  assert.deepEqual(allowedOf(STRINGS, URL, held).found, []);
  assert.deepEqual(allowed.filter((each) => each.startsWith("/")),
                   ["/tree/main/docs", "/blob/main/docs/x", "/tree/main/openspec", "/pull/1"]);
  for (const each of [`${URL}.git`, `${URL}/pull/12`, `${URL}/raw/main/docs/x`,
                      `${URL}/releases/download/v1/app.apk`, `git clone ${URL}/blame/main/docs`,
                      `git clone github.com/${REPO}`]) {
    assert.deepEqual(allowedOf([each], URL, held).found, [], each);
  }
  assert.deepEqual(allowedOf([`${URL}/tree/main/gone`], URL, held).found,
                   [`lib/site.ts: ${URL}/tree/main/gone: main holds no gone`]);
  for (const each of [`${URL}/blob/dev/docs`, `${URL}/wiki`, `${URL}/issues/main/docs`,
                      `${URL}/tree`,
                      `${URL}/tree/main`, `${URL}/tree/main/docs/`, `${URL}/tree/main/docs/../x`,
                      `${URL}/tree/main/./docs`, `${URL}/tree/main/a b`, `${URL}/tree/main/a%20b`,
                      `${URL}/tree/main/docs?x=1`, `${URL}/tree/main/docs#x`, `${URL}x`,
                      `https://raw.githubusercontent.com/${REPO}/main/docs`,
                      `http://github.com/${REPO}`, `see:${URL}`, `${URL} and ${URL}/tree/main/docs`,
                      `${URL}/TinyAssets/TinyAssets`,
                      `https://github.com/tinyassets/tinyassets`,
                      // Review 6322825977: only `git clone ` may come before the URL, and the
                      // repository is counted in every spelling.
                      "https://github.com/TinyAssets/TinyAsset%73/tree/main/openspec/specs# " +
                        "https://github.com/TinyAssets/TinyAssets",
                      `see ${URL}/blame/main/docs`, `x ${URL}`, `git clone  ${URL}`,
                      `${URL}/tree/main/docs/TinyAsset%73/TinyAssets`,
                      `${URL}/tree/main/docs/${REPO}`,
                      "https://github.com/TinyAssets/TinyAsset%73",
                      "https://github.com/TinyAssets/TinyAsset\\u0073"]) {
    assert.match(allowedOf([each], URL, held).found.join(), /the check cannot read it/, each);
  }
});

/** Every character `PAIRS` holds, and others that end a string somewhere or start a value. */
const ALPHABET = [...new Set([...PAIRS.quote, ...PAIRS.tag.before, ...PAIRS.tag.after,
                              ...PAIRS.plain.before, ...PAIRS.plain.after,
                              "\\", "'", "`", "=", "(", "&", "/", "\t", "\r", "x"])];
/**
 * Whether an allowed string between `open` and `close` counts, written here by hand: after a
 * quote and the backslashes before it, when the same follow it; after `>`, when `<` follows; and
 * in a plain file, after nothing, a space or a line feed, when nothing, a space or a line feed
 * follows.
 */
function counts(open, close, plain) {
  if (open.endsWith('"')) {
    return close.startsWith(/\\*"$/.exec(open)[0]);
  }
  const ends = (side) => side === undefined || side === " " || side === "\n";
  return (open.at(-1) === ">" && close[0] === "<")
    || (plain && ends(open.at(-1)) && ends(close[0]));
}
const FILES = [["index.html", false], [PAYLOAD, false], ["llms.txt", true]];
const SAMPLE = `${URL}/tree/main/docs`;
// A page's `&` starts no reference React writes here (no side holds `#` or `;`), so it fails too.
const promise = (open, close) => FILES.map(([file, plain]) =>
  (counts(open, close, plain) ? [] : ["unmade"])
    .concat(file.endsWith(".html") && `${open}${close}`.includes("&") ? ["unwritten"] : []));
const read = (open, close) => FILES.map(([file]) => fails(`${open}${SAMPLE}${close}`, file));

test("counts an allowed string only between a pair, for every two characters each side", () => {
  const sides = [""];
  for (const side of sides) {
    if (side.length < 2) sides.push(...ALPHABET.map((each) => side + each));
  }
  for (const open of sides) {
    for (const close of sides) {
      assert.deepEqual(read(open, close), promise(open, close), JSON.stringify([open, close]));
    }
  }
  for (let before = 0; before <= 4; before += 1) {
    for (let after = 0; after <= 4; after += 1) {
      const [open, close] = [`${"\\".repeat(before)}"`, `${"\\".repeat(after)}"`];
      assert.deepEqual(read(open, close), promise(open, close), JSON.stringify([open, close]));
    }
  }
});

test("counts no other character as a side of a pair", () => {
  const candidates = [...Array(128).keys()].map((code) => String.fromCharCode(code))
    .concat(["\u00a0", "\u2028", "\ufeff", "\u00e9", "\u3000"]);
  for (const each of candidates) {
    for (const other of ["", '"', "<", ">", " ", "\n"]) {
      for (const [open, close] of [[each, other], [other, each]]) {
        assert.deepEqual(read(open, close), promise(open, close), JSON.stringify([open, close]));
      }
    }
  }
});

test("refuses review 6322497658's routes and attributes the browser reads on", () => {
  for (const [code, file] of [
    ['x=d+"/./tree/main/gone.md"', BUNDLE], ["x=`${d}\n/tree/main/gone.md`", BUNDLE],
    ['x="\\n/tree/main/gone.md"', BUNDLE], ['x="\\t/tree/main/gone.md"', BUNDLE],
    ['x=d+"/x/../tree/main/gone.md"', BUNDLE], ['x=d+"/./tree/main/docs"', BUNDLE],
    [`<a href='${SAMPLE}<x'>x</a>`, "index.html"], [`<a href=${SAMPLE}<x>x</a>`, "index.html"],
    [`<svg><a href='${SAMPLE}<x'/></svg>`, "icon.svg"],
  ]) {
    assert.deepEqual(fails(code, file), ["unmade"], code);
  }
});

test("refuses markup that runs or rebases a link, in any spelling, and only markup", () => {
  // Review 6322825977: a handler's join and a <base> under an allowed string pass the pairs.
  const onclick = `<a onclick='location="${URL}/tree/main/openspec"+"/gone.md"'>x</a>`;
  const based = `<base href="${URL}/tree/main/openspec"><a href="specs/gone.md">x</a>`;
  assert.deepEqual(fails(onclick), ["moved"]);
  assert.deepEqual(fails(based), ["moved"]);
  for (const [code, file] of [
    ['<a href="/x" ONCLICK="go()">x</a>', "index.html"], ['<a/onclick="go()">x</a>', "index.html"],
    ['<a href="/x"onmouseover=go()>x</a>', "index.html"], ["<a onclick\n=go()>x</a>", "index.html"],
    ['<svg><a onclick="go()"/></svg>', "icon.svg"], ['<BASE href="/">', "index.html"],
    ['<a onclick =go()>x</a>', "index.html"], ["<a\nonclick=go()>x</a>", "index.html"],
    ["<base/>", "index.html"], ['<g xml:base="/x"/>', "icon.svg"], ["<url>xml:base</url>", "a.xml"],
    ['<a href="javascript:go()">x</a>', "index.html"], ['<a href="JavaScript:go()">x</a>', "a.xml"],
    ['<a href="java&#x09;script:go()">x</a>', "index.html"],
    ['<a href="java\nscript:go()">x</a>', "index.html"], ["<p>&lt;base href=x&gt;</p>", "a.html"],
    ['<script>x="\\u003cbase href=/>"</script>', "index.html"],
    // A document embedded whole, whose references the browser decodes twice
    // (`&amp;#104;` is `h`), and an XML stylesheet, which transforms the document.
    ['<iframe srcdoc="&lt;a href=&quot;https://git&amp;#104;ub.com/x&quot;&gt;"></iframe>',
     "index.html"],
    ['<iframe SRCDOC =""></iframe>', "index.html"],
    ['<?xml-stylesheet type="text/xsl" href="/s.xsl"?><urlset/>', "sitemap.xml"],
  ]) {
    assert.ok(fails(code, file).includes("moved"), `${file}: ${code}`);
  }
  // Not markup: bundles hold all four in React DOM itself, and prose may name them.
  for (const [code, file] of [
    ['o.onload=()=>e(),x="xml:base",y="javascript:throw 1",z="<base"', BUNDLE],
    ["- onclick= and <base> and javascript: are refused\n", "llms.txt"],
    ['0:["$","base",null,{"onClick":"javascript:"}]\n', PAYLOAD],
    ['<a href="/x" data-onclick="y" baseline="w">x</a>', "index.html"],
    ["<p>on = off, a <basement></p>", "index.html"], ['<a data-srcdoc="x">y</a>', "index.html"],
  ]) {
    assert.deepEqual(fails(code, file), [], `${file}: ${code}`);
  }
});

test("refuses every character reference React does not write, in markup only", () => {
  // Review 6322978037: HTML's other named references and an unclosed numeric one are decoded by
  // the browser, not by the check, so each fails instead of being read.
  for (const [code, file] of [
    ['<a href="https://github&period;com/TinyAssets&sol;TinyAssets/tree&sol;main/gone">x</a>',
     "index.html"],
    ['<a href="javascript&colon;go()">x</a>', "index.html"],
    ['<a href="java&Tab;script:go()">x</a>', "index.html"],
    ['<a href="java&NewLine;script:go()">x</a>', "a.svg"],
    ['<a href="https://github&#46com/x">x</a>', "index.html"],
    ['<a href="https://github&#x2ecom/x">x</a>', "a.xml"], ["<p>R&D</p>", "index.html"],
    ["<p>a & b</p>", "index.html"], ["<p>&AMP</p>", "index.html"], ["<p>&#X2e;</p>", "index.html"],
    ["<p>&AMP;</p>", "index.html"], ["<p>&Lt;</p>", "index.html"],
    ['<script>x="&period;"</script>', "index.html"],
    ['<svg><script>x="&sol;"</script></svg>', "a.svg"],
    // Review 6421277189: no reference but React's five, so none numeric, `&#x27;` aside.
    ["<p>&apos;</p>", "index.html"], ["<p>&#46;</p>", "index.html"], ["<p>&#x2E;</p>", "a.xml"],
    ["<p>&#39;</p>", "index.html"], ["<p>&#x27</p>", "index.html"], ["<p>&#X27;</p>", "a.svg"],
    ['<svg><script>x="&#92;"</script></svg>', "index.html"],
  ]) {
    assert.ok(fails(code, file).includes("unwritten"), `${file}: ${code}`);
  }
  // React's own five, in text and in an attribute.
  assert.deepEqual(fails('<p title="&amp;&lt;&gt;&quot;&#x27;">&amp;&lt;&gt;&quot;&#x27;</p>'), []);
  // Not markup: a bundle, a payload or prose may hold any `&`.
  for (const [code, file] of [['x="&period;"&&y', BUNDLE], ["0:\"R&D &sol;\"" + "\n", PAYLOAD],
                              ["- R&D &period;\n", "llms.txt"]]) {
    assert.deepEqual(fails(code, file), [], `${file}: ${code}`);
  }
});

test("refuses a reference an SVG script's parser makes an escape, in a page or an SVG", () => {
  // Review 6421277189: the parser decodes `&#92;` to `\` before the script reads `\u002e`.
  // Markup may not hold the reference, and the script holds an `&`.
  const script = "<svg><script>location=\"https://github&#92;u002ecom/TinyAssets&#92;u002f" +
    "TinyAssets/tre&#92;u0065/main/openspec/specs\"</script></svg>";
  for (const file of ["gone.html", "icon.svg"]) {
    const found = fails(script, file);
    assert.ok(found.includes("unwritten") && found.includes("unscripted"), `${file}: ${found}`);
  }
});

test("reads markup's scripts only as the site's build writes them, and refuses any other", () => {
  // Review 6078zd: three scripts the browser runs as the check did not read them, each joining
  // onto an allowed string.
  const join = `location="${SAMPLE}"+"/gone.md"`;
  const reshaped = `<svg><script>0\n&quot;/*&quot;;${join};//*/</script></svg>`;
  for (const [code, file] of [
    [reshaped, "gone.html"], [reshaped, "icon.svg"],
    [`<script>${join}</script >`, "x.html"],
    ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg">' +
     `<s:script>${join}</s:script></svg>`, "icon.svg"],
    // Each other form the build does not write.
    [`<SCRIPT>${join}</SCRIPT>`, "index.html"], [`<script>${join}</script\t>`, "index.html"],
    [`<script type='module'>${join}</script>`, "index.html"],
    [`<script defer>${join}</script>`, "index.html"], [`<script async>${join}</script>`, "x.html"],
    [`<script data-x="1">${join}</script>`, "index.html"],
    [`<script>x=1</script>`, "a.svg"], ["<url><script>x=1</script></url>", "sitemap.xml"],
    ["<script>x=1&&y</script>", "index.html"], ["<script>x=&quot;1&quot;</script>", "index.html"],
    ["<script><!--<script>x=1</script>-->y</script>", "index.html"],
    ['<script>x="<SCRIPT>"</script>', "index.html"],
    ['<p title="&lt;script">x</p>', "index.html"], ["<x:script>x</x:script>", "index.html"],
    // Review 6078ze: a body the browser tokenizes inside an <svg> the check took for closed, a
    // comment or a child element dropping the `;0` the raw text holds.
    [`<svg><!--</svg>--><script>location="${SAMPLE}"/*<!--*/;0/*-->*/+"/gone.md"</script></svg>`,
     "gone.html"],
    [`<svg><g aria-label="</svg>"></g><script>location="${SAMPLE}"/*<!--*/;0/*-->*/+"/gone.md"` +
     "</script></svg>", "gone.html"],
    [`<svg><!--</svg>--><script>location="${SAMPLE}"/*<g>*/;0/*</g>*/+"/gone.md"</script></svg>`,
     "gone.html"],
    // Each opener the tokenizer reads in a body, outside an <svg> too.
    ["<script>x=1/*<g>*/</script>", "index.html"], ["<script>x=1/*<?x?>*/</script>", "index.html"],
    ["<script>x=1/*</g>*/</script>", "index.html"], ["<script>x=1/*<!x>*/</script>", "index.html"],
    ["<script>x=1/*<Z>*/</script>", "index.html"],
    // Review 6078zf: the browser keeps a tag's first `type` and drops the second, so this one runs
    // as a script the check took for JSON. Each attribute is taken once, and `type` only as the
    // JSON-LD's.
    [`<script type="text/javascript" type="application/ld+json">${join}</script>`, "x.html"],
    [`<script type="application/ld+json" type="text/javascript">${join}</script>`, "x.html"],
    [`<script type="application/ld+json" type="application/ld+json">${join}</script>`, "x.html"],
    [`<script async="" async="">${join}</script>`, "x.html"],
    [`<script type="text/javascript">${join}</script>`, "x.html"],
    [`<script type="module">${join}</script>`, "x.html"],
    [`<script type="application/json">${join}</script>`, "x.html"],
    // A source only of the site's own, and attributes parted only by HTML's whitespace.
    ['<script src="https://cdn.example/x.js"></script>', "x.html"],
    ['<script src="//cdn.example/x.js"></script>', "x.html"],
    ['<script src="/\\cdn.example/x.js"></script>', "x.html"],
    ['<script src="/x.js"></script>', "x.html"],
    ['<script src="/_next/static/../../x.txt"></script>', "x.html"],
    ['<script src="/_next/static/chunks/../x.js"></script>', "x.html"],
    ['<script src="/_next/static/css/a.css"></script>', "x.html"],
    ['<script src="/_next/static/chunks/a.js.map"></script>', "x.html"],
    // Review 6078zg: a `src` is held to the export's own `.js` files, not to a pattern, so no
    // folder (whose index.html the host serves), other file or other spelling of a path runs.
    ['<script src="/_next/static/chunks/gone.js"></script>', "x.html"],
    ['<script src="/_next/static/chunks/a.js/"></script>', "x.html"],
    ['<script src="/_next/static/chunks/a.js.html"></script>', "x.html"],
    ['<script src="/_next/static/chunks/%61.js"></script>', "x.html"],
    ['<script src="/_next/static/chunks/a.js?x=1"></script>', "x.html"],
    ['<script src="/_next//static/chunks/a.js"></script>', "x.html"],
    ['<script src="_next/static/chunks/a.js"></script>', "x.html"],
    [`<script\u000bid="a">${join}</script>`, "x.html"],
    [`<script\u00a0id="a">${join}</script>`, "x.html"],
  ]) {
    assert.ok(fails(code, file).includes("unscripted"), `${file}: ${code}`);
  }
  // Review 6078zg's two files: a folder named like a bundle, whose index.html the host serves to
  // a script's fetch, and the browser runs (`<!--` comments out its first line).
  const folder = [["_next/static/chunks/a.js/index.html",
                   `<!--\nlocation="${URL}/tree/main/openspec"+"/gone.md"//-->`],
                  ["x.html", '<script src="/_next/static/chunks/a.js"></script>'],
                  ["llms.txt", `- Source: ${URL}\n`]];
  assert.deepEqual(problems(folder, allowed, REPO).map(kind), ["unscripted"]);
  assert.deepEqual(problems([...folder.slice(1), [BUNDLE, "x=1"]], allowed, REPO), []);
  // A script read as a script, whatever its other attributes say.
  assert.deepEqual(fails(`<script id="json">${join}</script>`), ["built"]);
  // A script inside an <svg> in a page is read as any other: it runs its raw text there too.
  assert.deepEqual(fails(`<svg><g><script>${join}</script></g></svg>`), ["built"]);
  assert.deepEqual(fails(`<svg><!--</svg>--><script>location="${SAMPLE}"</script></svg>`), []);
  // The forms the build writes, and markup outside an SVG.
  for (const code of [
    '<script src="/_next/static/chunks/a.js" async=""></script>',
    '<script src="/_next/static/chunks/a.js" id="_R_" async=""></script>',
    '<script src="/_next/static/chunks/p.js" noModule=""></script>',
    '<script type="application/ld+json">{"a":"b"}</script>',
    '<script>self.__next_f.push([1,"x"])</script>',
    '<svg><path d="M0"/></svg><script>x=1</script>', '<svg/><script>x=1</script>',
    "<svg><g><script>x=1</script></g></svg>", "<script>x=a< b||a<1||a<=b||a<_</script>",
    '<script\tsrc="/_next/static/chunks/a.js"\nasync=""></script>',
    "<p>the scripts and <b>prescript</b> words</p>",
  ]) {
    assert.deepEqual(fails(code), [], code);
  }
  assert.deepEqual(fails('x="<script>"+"</script >"', BUNDLE), []);
});

test("refuses every data: URL in markup, which embeds a document the check does not read", () => {
  // Review 6322978037: a base64 document, of any type, in any element.
  for (const [code, file] of [
    ['<iframe src="data:text/html;base64,PGEgaHJlZj0iIj4="></iframe>', "index.html"],
    ['<object data="data:image/svg+xml;base64,PHN2Zz4="></object>', "index.html"],
    ['<img src="data:image/png;base64,iVBORw0=">', "index.html"],
    ['<image href="DATA:image/svg+xml,%3Csvg%3E"/>', "a.svg"],
    ['<a href="da&#9;ta:text/html,x">x</a>', "index.html"], ["<p>metadata: x</p>", "a.xml"],
  ]) {
    assert.ok(fails(code, file).includes("moved"), `${file}: ${code}`);
  }
  assert.deepEqual(fails('e.src="data:image/png;base64,iVBORw0="', BUNDLE), []);
});

test("refuses every earlier round's link, which is no allowed string between a pair", () => {
  const cases = [];
  for (const end of ["\n", "\r", "\t", " ", '"', "<", ">", "`", "${", "\r\n", "\n${", "\ufeff",
                     "\u00a0", "\u2028", "\u3000", "&quot;", "%22", "\\", ".", ",", ")", ":443"]) {
    cases.push([row(0, { href: `${SAMPLE}${end}/gone.md` }), PAYLOAD],
               [`<p>see ${SAMPLE}${end}/gone.md</p>`, "index.html"],
               [`x=${JSON.stringify(`${SAMPLE}${end}/gone.md`)}`, BUNDLE]);
    // A quote closes an attribute's value, so the href is the allowed string and no more.
    if (end !== '"') cases.push([`<a href="${SAMPLE}${end}/gone.md">x</a>`, "index.html"]);
  }
  for (const value of [`${SAMPLE}\n`, `${SAMPLE}\n next`, `${SAMPLE} other`,
                       `git clone ${URL}.git\ncd TinyAssets`, `${URL}\n/tree/main/gone.md`,
                       `${URL}/\n/tree/main/gone.md`, "https://github.com/TinyAssets/\tTinyAssets",
                       "https://github.com/Tiny\nAssets/TinyAssets/tree/main/x",
                       "https://github.com/someone/else/blob/main/a\n/b"]) {
    cases.push([row(0, { a: value }), PAYLOAD]);
  }
  for (const piece of ['x="/tree/main/docs\\r\\n/gone.md"', 'x="/tree/main/docs\\"\\n/gone.md"',
                       'x="https://github.com/TinyAssets/Tiny\\nAssets/tree/main/x"',
                       '"".concat(d,"/tree/main/openspec\\n").concat(tail)',
                       `"see ${URL}/tree/main/openspec now"`, "`${d}/tree/main/a$`",
                       's={path:"tree/main/docs/gone-spec"}', 'x="tree\\\\main\\\\x"',
                       'x="\\\\tree\\\\main\\\\x"', 'x="/tree/main/docs\\u002fx"',
                       '"".concat(d,"/tree/").concat(r,"/x")',
                       '"".concat(d,"/blob/main/").concat(p)',
                       'x="https://github.com/vercel/next.js/../../TinyAssets/TinyAssets/x"']) {
    cases.push([piece, BUNDLE]);
  }
  for (const page of [`<p>${SAMPLE}"x</p>`, `<p>${SAMPLE} x</p>`, `<p>${SAMPLE}\nx</p>`,
                      `<a href='${SAMPLE}'>x</a>`,
                      `<code>git clone ${URL}.git\ncd TinyAssets</code>`,
                      `<a href=${SAMPLE}>x</a>`, `<p>${URL}/blob/main/docs/a(1).md</p>`,
                      `<p>${URL}/blob/main/a%20b.md</p>`, `<a href="${URL}/blob/main/a&amp;b.md">`,
                      `<a title="${URL}/blob/main/docs/x&quot;">`,
                      `<a href="${SAMPLE}&#60;/gone.md">`, `<a href="${SAMPLE}/\u00e9">`,
                      `<a href="${URL}/blob/main/docs&#x5C;y&#47;z">`,
                      `<a href="${URL}/tree/main/docs\\new.md">`, `<a href="${URL}/wiki/Home">`,
                      `<a href="${URL}/blob/v1/docs/x">`, `<a href="${URL}/tree">`,
                      `<a href="raw.githubusercontent.com/${REPO}/main/docs">`,
                      `<a href="${URL}/tree/main/docs/../../../x/y">`]) {
    cases.push([page, "index.html"]);
  }
  for (const text of [`see ${SAMPLE}\r\nnext`, `see ${SAMPLE}\\x`, `(see ${SAMPLE})`,
                      `see ${SAMPLE}, then`, `See ${URL}/blob/main/docs/x.`]) {
    cases.push([text, "llms.txt"]);
  }
  cases.push([`<svg><a href="${SAMPLE} /gone.md"/></svg>`, "icon.svg"],
             [`<svg><a href="${SAMPLE}\n/gone.md"/></svg>`, "icon.svg"],
             [`a{background:url(${URL}/raw/main/x.png)}`, "a.css"],
             [`a{background:url("${SAMPLE}/gone.png")}`, "a.css"], [`${SAMPLE}`, "CNAME"]);
  for (const start of [URL, SAMPLE, "https://github.com/vercel/next.js"]) {
    for (const dots of ["..", "%2e%2e", ".%2e"]) {
      for (let levels = 1; levels <= 4; levels += 1) {
        const link = `${start}${`/${dots}`.repeat(levels)}/${REPO}/blob/main/docs/x`;
        cases.push([row(0, { href: link }), PAYLOAD]);
      }
    }
  }
  for (const host of ["GitHub.com", "WWW.GitHub.com", "github.com:443", "github%2Ecom",
                      "git%68ub.com", "github.com.", "\uff47\uff49\uff54\uff48\uff55\uff42.com",
                      "git\u00adhub.com", "github\u3002com", "git\nhub.com", "user@github.com"]) {
    for (const scheme of ["https://", "HTTPS://", "http://", "//", ""]) {
      cases.push([row(0, { href: `${scheme}${host}/${REPO}/blob/main/docs/x` }), PAYLOAD]);
    }
  }
  for (const [code, file] of cases) {
    assert.ok(fails(code, file).includes("unmade"), `${file}: ${JSON.stringify(code)}`);
  }
  // A plain file's prose ends a link at a space or a line feed.
  for (const text of [`see ${SAMPLE} here`, `see ${SAMPLE}\nnext`, `${SAMPLE}`]) {
    assert.deepEqual(fails(text, "llms.txt"), [], JSON.stringify(text));
  }
});

test("finds the repository, GitHub or a tree route in each spelling the check reads", () => {
  for (const text of ["notgithub.com/TinyAssets/TinyAssets/blob/main/z", "TinyAssets%2fTinyAssets",
                      "repo: tinyassets/TINYASSETS", "\uff34inyAssets/TinyAssets",
                      `https://codeload.github.com/${REPO}/zip/main`, "git\nhub.com/x",
                      `https://tinyassets.io/?u=${URL}`, "github&#46;com/x",
                      `https://github.com/login?return_to=/${REPO}/tree/main/x`,
                      "TinyAssets&#x2F;TinyAssets", "git\u00adhub.com", "github\u3002com/x",
                      "x/.%2Ftree%2Fmain", "\\u0067ithub.com", "\\x2Ftree\\x2Fmain", "\\/tree\\/x",
                      "\\\\u002ftree/x", "\\u{2F}blob/x", "raw.githubusercontent.com/x",
                      "www.GitHub.com/x", "/Tree/x", "\\blame\\x", "./edit/x", "a.tree/x",
                      "git\\u{68}ub.com/x", "TinyAssets\\/TinyAssets"]) {
    for (const [code, file] of [[text, "llms.txt"], [row(0, { a: text }), PAYLOAD],
                                [`<p>${text}</p>`, "index.html"]]) {
      assert.ok(fails(code, file).length > 0, `${file}: ${JSON.stringify(text)}`);
    }
  }
  for (const text of ["api.github.com/x", "github.community", "mygithub.com", "subtree/x",
                      "tree", "x.blob", "edit-x/y", "GitHub", "/treehouse/x", "tinyassets.io"]) {
    assert.deepEqual(fails(`<p>${text}</p>`), [], text);
  }
  const spelled = (text) => spellings(text, "a test");
  for (const each of ["a&amp;\\u0042cd", "a&\\u0042cd", "a&bcd", "a&u0042cd"]) {
    assert.ok(spelled("A&amp;\\u0042%43\t\uff24").includes(each), each);
  }
  // Each encoding is read after any other, up to the round bound: a reference makes an escape,
  // an escape makes a reference, a script's escape makes CSS's.
  assert.ok(spelled("&#92;u0041").includes("a"));
  assert.ok(spelled("\\u0026#46;").includes("."));
  assert.ok(spelled("\\\\72 aw").includes("raw"));
  assert.ok(spelled("&amp;amp;amp;#46;").includes("."));
  // Every escape a script's string reads: any character, a line continuation and the controls.
  assert.ok(spelled("git\\hub.co\\m").includes("github.com"));
  assert.ok(spelled("git\\\nhub.com").includes("github.com"));
  assert.ok(spelled("git\\\u2028hub.com").includes("github.com"));
  // CSS reads `\0`, `\b` and `\f` as hex: U+FFFD, U+000B and U+000F.
  assert.deepEqual(spelled("\\0\\b\\f\\v"), ["\\0\\b\\f\\v", "\0\b\f\v", "\ufffd\u000b\u000fv"]);
  // And CSS's: up to six hex digits and one space after, and a continuation at a form feed.
  assert.ok(spelled("\\67 it\\000068 ub.com").includes("github.com"));
  assert.ok(spelled("git\\\fhub.com").includes("github.com"));
  // A code point past the last is U+FFFD, not a failure to read.
  assert.ok(spelled("\\u{110000}&#1114112;").includes("\ufffd\ufffd"));
  // Past the bound a region fails as too deeply encoded rather than being read in part: five
  // depths of escapes beside seven of references in one region take twelve rounds.
  const deep = `${"\\".repeat(16)}b &${"amp;".repeat(6)}lt;`;
  assert.throws(() => spellings(deep, "deep.js"), /^Error: deep\.js: it is too deeply encoded/);
  assert.throws(() => fails(`x="${deep}"`, BUNDLE), /a\.js: it is too deeply encoded/);
  // Review 6078zh: parts of a file encoded apart do not multiply. A page tells Windows users
  // where the config lives and shows it as JSON, so its markup and its payload hold one, two,
  // four and eight backslashes: honest, and read.
  const prose = "%APPDATA%\\Claude\\claude_desktop_config.json";
  const config = '{"command": "C:\\\\Users\\\\you\\\\AppData\\\\Roaming\\\\npm\\\\npx.cmd"}';
  const shown = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const developers = `<p>Edit <code>${shown(prose)}</code></p>` +
    `<pre><code>${shown(config)}</code></pre>` +
    pushed(row(0, ["$", "p", null, { children: ["Edit ", prose] }]) +
           row(1, ["$", "pre", null, { children: config }]));
  assert.equal((developers.match(/(?<!\\)\\{8}(?!\\)/g) ?? []).length, 6);
  assert.deepEqual(fails(developers, "developers/index.html"), []);
  // Six parts, each at its own depth, read as each part's texts, not their 64 combinations.
  const apart = [1, 2, 4, 8, 16, 32].map((count) => `${"\\".repeat(count)}n`).join(",");
  assert.ok(spelled(apart).length < 64, String(spelled(apart).length));
  // Each way a script spells a link, in a bundle and a page's script, and a stylesheet's.
  const gone = "https://git\\hub.com/Tiny\\Assets/Tiny\\Assets/tre\\e/main/gone";
  const continued = "https://git\\\nhub.com/Tiny\\\nAssets/Tiny\\\nAssets/tre\\\ne/main/gone";
  for (const link of [gone, continued]) {
    assert.ok(fails(`location="${link}"`, BUNDLE).includes("unmade"), link);
    assert.ok(fails(`<script>location="${link}"</script>`).includes("unmade"), link);
  }
  const css = 'a{background:url("https://git\\68 ub.com/Tiny\\41 ssets/Tiny\\41 ssets/' +
    '\\74 ree/main/gone")}';
  assert.ok(fails(css, "_next/static/css/a.css").includes("unmade"));
  assert.ok(fails(`<p style='${css}'>x</p>`).includes("unmade"));
  // Review 6078zg: a style a bundle sets, a script's string and then CSS, and markup a bundle
  // writes into an `srcdoc`, whose references the browser decodes twice.
  for (const literal of [
    'x={backgroundImage:"url(https://\\\\72 aw.githubusercontent.com/TinyAsset\\\\73/TinyAssets/' +
      'main/docs/gone.png)"}',
    'x={__html:\'<iframe srcdoc="<a target=_top href=https://github&amp;#46;com/TinyAssets' +
      '&amp;#47;TinyAssets/tree&amp;#47;main/openspec/specs>specs</a>"></iframe>\'}',
  ]) {
    assert.ok(fails(literal, BUNDLE).includes("unmade"), literal);
  }
});

test("fails a script's literal naming the repository when the script joins more after it", () => {
  const joined = [
    '"".concat(d,"/tree/main/openspec").concat(tail)', '"".concat(d,"/tree/main/openspec")+tail',
    '(("/tree/main/openspec")) + tail', '"/tree/main/openspec"+tail',
    "`${d}/tree/main/openspec${tail}`", '"".concat(d,"/tree/main/openspec",tail)',
    'd.concat("/tree/main/openspec", tail)', '"".concat("a\\"b",d,"/tree/main/openspec",tail)',
    `"${URL}/tree/main/openspec"+tail`, `"${URL}".concat(tail)`,
    "x.concat(`${d}/tree/main/openspec`, tail)", '"".concat(f(d),"/tree/main/openspec",tail)',
    '"".concat((a||b),"/tree/main/openspec",tail)', '"".concat(`${d}`,"/tree/main/openspec",tail)',
    '(a?"/tree/main/openspec":b)+tail', '("/tree/main/openspec"||b).concat(tail)',
    '(0,"/tree/main/openspec")+tail', '`${"/tree/main/openspec"}${tail}`',
    '`${"/tree/main/openspec"}/x`', '`${"/tree/main/openspec"}`+tail',
    '"/tree/main/openspec".concat()+tail', '(x+="/tree/main/openspec")+tail',
    '"https://github.com/"+"Tiny"+"Assets/tree/main/x"', `"github.com/${REPO}"+tail`,
    '"/Tree/main/openspec"+tail',
    // `await` and an assignment pass the value on; a property read may build on it.
    '(await "/tree/main/openspec")+tail', '(a="/tree/main/openspec")+tail',
    '(a||="/tree/main/openspec")+tail', '(a??="/tree/main/openspec").concat(tail)',
    '(a&&="/tree/main/openspec")+tail', '"/tree/main/openspec".replace(/$/,tail)',
    '"/tree/main/openspec"[k](tail)', '"/tree/main/openspec".padEnd(40,tail)',
    // A module reads `await` LF `(…)` as the operator, a classic script as a call.
    'r=await\n("/tree/main/openspec")+tail',
  ];
  for (const piece of joined) {
    assert.ok(fails(piece, BUNDLE).includes("built"), piece);
  }
  for (const piece of ['s={a:"".concat(d,"/tree/main/openspec"),plan:x}',
                       'd.concat("/tree/main/openspec")', '"/tree/main/openspec".concat()',
                       'x+="/tree/main/openspec"', 'a?"/tree/main/openspec":tail',
                       '"/tree/main/openspec"||tail', 'u(d,"/tree/main/openspec")',
                       `[].concat([a,"${URL}/blob/main/docs/x",x])`, '`${"/tree/main/openspec"}`',
                       `p=JSON.parse('{"repo":"${URL}"}'),q=1`, '"".concat(d,"/").concat(e.path)',
                       '[d,"tree","main",tail].join("/")', 'x="see "+y',
                       '[d,"/tree/main/openspec",tail].join("")', 'a="/tree/main/openspec"',
                       '(a="/tree/main/openspec",0)+tail', 'x=(a==="/tree/main/openspec")+tail',
                       'b[a="/tree/main/openspec"]', 'x=a+=await "/tree/main/openspec"']) {
    assert.deepEqual(fails(piece, BUNDLE), [], piece);
  }
  assert.deepEqual(fails('<script>x="".concat(d,"/tree/main/openspec")+tail</script>'),
                   ["built"]);
  assert.deepEqual(fails(`<script type="application/ld+json">{"sameAs":["${URL}"]}</script>`),
                   []);
  assert.deepEqual(fails(`<p>x</p>${pushed(row(0, ["$", "a", null, { href: SAMPLE }]))}`), []);
});

test("allows core-js's two links as the export bundles them, and no other version", () => {
  const license = "https://github.com/zloirock/core-js/blob/v3.38.1/LICENSE";
  assert.deepEqual(fails(`x={license:"${license}",source:"https://github.com/zloirock/core-js"}`,
                         BUNDLE), []);
  assert.deepEqual(fails(`x="${license.replace("3.38.1", "3.39.0")}"`, BUNDLE), ["unmade"]);
});

test("fails loudly on a script that does not parse, and on an export with no link", () => {
  assert.throws(() => problems([[BUNDLE, `x=("${URL}"`]], allowed, REPO),
                /_next\/static\/chunks\/a\.js:1:\d+: the script does not parse/);
  assert.throws(() => problems([["index.html", "no link"]], allowed, REPO), /no file links/);
  // `<!--` as code opens a comment in a browser and is `<`, `!`, `--` to TypeScript, so the
  // browser joins what TypeScript reads as a comparison.
  assert.throws(() => fails(`location="${SAMPLE}"<!--x\n+"/gone.md"`, BUNDLE),
                /_next\/static\/chunks\/a\.js:1:\d+: the script holds <!--/);
  assert.throws(() => fails(`x=a<!--b`, BUNDLE), /holds <!--/);
  assert.deepEqual(fails('x=a< !--b,y="<!--",z=/<!--/,w=a<<!--b', BUNDLE), []);
});

test("reads each file as UTF-8, and fails one a browser reads otherwise", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  assert.equal(textOf("icon.svg", Buffer.from(svg)), svg);
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?><urlset/>';
  assert.equal(textOf("sitemap.xml", Buffer.from(sitemap)), sitemap);
  assert.equal(textOf("a.js", Buffer.from("\ufeffx=1")), "\ufeffx=1");
  const utf16 = '<?xml version="1.0" encoding="UTF-16"?><svg xmlns="http://www.w3.org/2000/svg">' +
    `<a href="${URL}/tree/main/openspec/specs"><text>x</text></a></svg>`;
  for (const [file, bytes] of [
    ["index.html", Buffer.from("\ufeff<p>x</p>", "utf16le")],
    ["a.js", Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from("x=1", "latin1")])],
    ["icon.svg", Buffer.from('<?xml version="1.0" encoding="ISO-2022-JP"?><svg/>')],
    ["sitemap.xml", Buffer.from("<?xml version='1.0' encoding='windows-1252'?><urlset/>")],
    // Review 6078zg: UTF-16 with no byte order mark, which an SVG's sniffing reads as UTF-16
    // (`3C 00 3F 00` as LE, `00 3C 00 3F` as BE); any text holding a NUL fails.
    ["icon.svg", Buffer.from(utf16, "utf16le")],
    ["icon.svg", Buffer.from(utf16, "utf16le").swap16()],
    ["a.js", Buffer.from("x=1\0")], ["CNAME", Buffer.from("x\0")], ["a.txt", Buffer.from("\0")],
  ]) {
    assert.throws(() => textOf(file, bytes), /reads it in an encoding other than UTF-8/, file);
  }
  // A kind the check does not read as a browser does: an XHTML page is markup.
  for (const file of ["a.xhtml", "a.htm", "a.xsl"]) {
    assert.throws(() => textOf(file, Buffer.from("<p>x</p>")), /does not read a \.\w+ file/, file);
  }
  for (const file of ["CNAME", "favicon.ico", "manifest.webmanifest", "a.css", "a.txt"]) {
    assert.equal(textOf(file, Buffer.from("x")), "x", file);
  }
  // An image's bytes hold NULs, and are no text.
  for (const file of ["icon.png", "favicon.ico"]) {
    assert.equal(textOf(file, Buffer.from([0x89, 0, 0])).length, 3, file);
  }
  // A plain file's text that looks like a declaration is not one: the host names its UTF-8.
  const declared = '<?xml version="1.0" encoding="ISO-8859-1"?>';
  assert.equal(textOf("a.txt", Buffer.from(declared)), declared);
});

test("names each file's problem", () => {
  const files = [
    ["index.html", `<a href="${SAMPLE}">x</a><a href="${URL}/tree/main/gone">y</a>`],
    [BUNDLE, 'x="".concat(d,"/tree/main/openspec")+p'],
    ["llms.txt", `- Source: ${URL}\n- Old: github.com/TinyAssets/Old\n`],
  ];
  // Each needle outside the allowed strings, in its region as spelled (an LF dropped, lowercased).
  assert.deepEqual(problems(files, allowed, REPO), [
    `index.html: …https://github.com/tinyassets/tinyassets/tree/ma…: ${UNMADE}`,
    `index.html: …https://github.com/tinyassets/tinyassets/tree/main/gone"…: ${UNMADE}`,
    `index.html: …nyassets/tinyassets/tree/main/gone"…: ${UNMADE}`,
    `${BUNDLE}: /tree/main/openspec: ${BUILT}`,
    `llms.txt: …- source:  - old: github.com/tinyassets/old…: ${UNMADE}`,
  ]);
});

test("holds a path git's index lists, a file or a folder, and nothing else", () => {
  // An untracked file of the checkout, as `out/` and `node_modules/` are, is not held.
  const probe = `.untracked-probe-${process.pid}`;
  writeFileSync(resolve(here, probe), "");
  try {
    const inIndex = indexHolds(resolve(here, "../../.."));
    for (const path of ["", "LICENSE", "WebSite", "WebSite/site-react/package.json"]) {
      assert.equal(inIndex(path), true, path);
    }
    for (const path of [`WebSite/site-react/scripts/${probe}`, "WebSite/site-react/out", "Web"]) {
      assert.equal(inIndex(path), false, path);
    }
  } finally {
    rmSync(resolve(here, probe));
  }
});

test("reads the repository from the legal record, which must be a GitHub repository's URL", () => {
  const record = JSON.parse(readFileSync(resolve(here, "../lib/legal-info.json"), "utf8"));
  assert.equal(repositoryOf(record.platform_repo), REPO);
  for (const bad of ["https://example.com/x", `${URL}/`, `http://github.com/${REPO}`, undefined]) {
    assert.throws(() => repositoryOf(bad), /not a GitHub repository's URL/, String(bad));
  }
});
