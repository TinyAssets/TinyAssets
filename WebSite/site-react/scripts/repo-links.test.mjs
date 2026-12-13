import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CHARACTERS, indexHolds, linksIn, problems, repositoryOf } from "./repo-links.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = "TinyAssets/TinyAssets";
const URL = `https://github.com/${REPO}`;
const paths = (text, options) => linksIn(text, REPO, options).links.map((each) =>
  each.path ?? each.unread ?? "");
const ENDLESS = "the check cannot read where it ends";
const UNSEEN = "it names GitHub or the repository outside any link the check reads";
const BUNDLE = { file: "_next/static/chunks/a.js" };
const PAYLOAD = { file: "developers/index.txt" };
/** A payload row of `value`, as Next writes one. */
const row = (id, value) => `${id}:${JSON.stringify(value)}\n`;
/** A page holding `rows` as its inline payload, in two pushes as Next streams them. */
const pushed = (rows) => [rows.slice(0, 7), rows.slice(7)].map((part) =>
  `<script>self.__next_f.push(${JSON.stringify([1, part])})</script>`).join("");

test("reads a page's link to main in each form, by its path from the root", () => {
  const page = [
    `<a href="${URL}/tree/main/docs/x">`, `${URL}/blob/main/docs/x#part`,
    `"${URL}/raw/main/docs/x?plain=1"`, `${URL}/edit/main/docs/x`, `${URL}/commits/main/docs/x`,
    `${URL}/blame/main/docs/x/`, `http://www.github.com/${REPO}/blob/main/docs/x`,
    `github.com/${REPO}/tree/main/docs/x`, `href="//github.com/${REPO}/blob/main/docs/x"`,
    `https://raw.githubusercontent.com/${REPO}/refs/heads/main/docs/x`,
    `raw.githubusercontent.com/${REPO}/main/docs/x`, `${URL}/blob/main/a%20b.md`,
    `${URL}/tree/main`,
  ].map((each) => `<p>${each}</p>`).join("\n");
  assert.deepEqual(paths(page), [...Array(11).fill("docs/x"), "a b.md", ""]);
  // A page's markup is no prose: closing punctuation is the path's, as in a client
  // component's href.
  assert.deepEqual(paths(`<a href="${URL}/blob/main/docs/x.">`), ["docs/x."]);
});

test("reads every character a path holds, a backslash as the browser's /", () => {
  for (const [page, path] of [
    [`${URL}/blob/main/docs/a(1).md`, "docs/a(1).md"],
    [`${URL}/blob/main/docs/x,y;z[1]{2}'q`, "docs/x,y;z[1]{2}'q"],
    [`<a href="${URL}/tree/main/docs\\new.md">`, "docs/new.md"],
    [`<a href="${URL}/blob/main/docs\\readme.md">`, "docs/readme.md"],
    [`<a href="${URL}/blob/main/a&amp;b.md">`, "a&b.md"],
    [`<a title="${URL}/blob/main/docs/x&quot;">`, "docs/x"],
    [`<a href="${URL}/blob/main/docs&#x5C;y&#47;z">`, "docs/y/z"],
  ]) {
    assert.deepEqual(paths(page), [path], page);
  }
  assert.deepEqual(paths(`<a href="${URL}/blob/main/docs/x">${URL}/blob/main/docs/x</a>`),
                   ["docs/x", "docs/x"]);
});

test("reads a page's payload as Next writes it, inline and in its index.txt", () => {
  const rows = row(0, ["$", "a", null, { href: `${URL}/tree/main/docs\\new.md` }]) +
               row(1, { children: `git clone ${URL}.git\ncd TinyAssets` }) +
               `:HL${JSON.stringify(["/_next/static/css/a.css", "style"])}\n` +
               `2:I${JSON.stringify([3703, [], "default"])}\n` + row(3, { path: "tree/main/x" });
  assert.deepEqual(paths(rows, PAYLOAD), ["docs/new.md", "", "x"]);
  assert.deepEqual(paths(`<p>page</p>${pushed(rows)}`), ["docs/new.md", "", "x"]);
  const text = `→ ${URL}/tree/main/docs\\new.md "1" 2:{`;
  assert.deepEqual(paths(`1:T${Buffer.byteLength(text).toString(16)},${text}` +
                         row(2, `${URL}/blob/main/LICENSE`), PAYLOAD), ["docs/new.md", "LICENSE"]);
  for (const bad of ["<html>", '"no id"\n', '0:{"href":', `1:T99,${URL}`]) {
    assert.throws(() => paths(bad, PAYLOAD), /does not parse/, bad);
  }
  assert.throws(() => paths("<script>self.__next_f.push([1, '0:{'])</script>"), /does not parse/);
});

/**
 * What the check promises for a link to `docs` followed by `after`, in a text of the kind `kind`
 * (`value`, a page's `markup`, or a plain file's `text`). Its own prose rules, written here by
 * hand: a link stops at whitespace, a mark or a `${`, and its path is where the URL standard's
 * parser (Node's `URL`) takes the browser, `%xx` decoded, with no trailing `/`. The browser
 * reads the link on to where it ends: in markup, a quote, `<` or `>`; in a plain file, a space or
 * a line feed; in a value, a space; or the text's end. Where that reading's path is not the
 * link's, the link is refused. In a plain file, closing punctuation at the end of either ends a
 * sentence.
 */
function promised(after, kind) {
  const tree = `/${REPO}/tree/main`;
  const pathOf = (link) => {
    const { pathname } = new globalThis.URL(`${URL}/tree/main/${kind === "text"
      ? link.replace(/[.,:;!]+$/, "") : link}`);
    assert.ok(pathname.startsWith(tree), pathname);
    const path = pathname.slice(tree.length + 1);
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {}
    return decoded.replace(/\/+$/, "");
  };
  const stop = after.search(/[\s"`<>]|\$\{/);
  const written = `docs${stop < 0 ? after : after.slice(0, stop)}`;
  const end = after.search({ markup: /["<>]/, text: /[ \n]/, value: / / }[kind]);
  const read = `docs${end < 0 ? after : after.slice(0, end)}`;
  return pathOf(read) === pathOf(written) ? pathOf(written) : ENDLESS;
}

/**
 * The URL standard's own characters in a path (url.spec.whatwg.org): its separators and dot
 * segments (`/`, `\`, `.`), what ends a path (`?`, `#`), its escape (`%`), its path
 * percent-encode set (space, `"`, `#`, `<`, `>`, `?`, backtick, `{`, `}`), and the C0 controls,
 * which it also strips from a URL's ends (here U+0001), and tab, CR and LF, which it drops
 * anywhere.
 */
const PARSER = "/\\.?#% \"<>`{}\t\r\n\u0001";
/**
 * Every character the check (`CHARACTERS`) or the parser reads a link's path by, other
 * whitespace (a no-break space), whitespace that is also a C0 control, which the parser
 * strips from a URL's ends (a line tabulation), and one other character (`x`).
 */
const ALPHABET = [...new Set([...Object.values(CHARACTERS).join(""), ...PARSER, "\u00a0", "\v",
                                "x"])];
/** A character no candidate is, standing for "more" around a candidate. */
const MORE = "\ue001";
/** How the check reads a link to `docs` and `after`: in a value, markup and a plain file. */
const read = (after) => [paths(row(0, { href: `${URL}/tree/main/docs${after}` }), PAYLOAD),
                         paths(`see ${URL}/tree/main/docs${after}`),
                         paths(`see ${URL}/tree/main/docs${after}`, { file: "llms.txt" })];
/** What the model promises for `after`, in the same three kinds. */
const promises = (after) => ["value", "markup", "text"].map((kind) => [promised(after, kind)]);

test("refuses a value's link to a path where the browser reads on past its end", () => {
  for (const end of ["\n", "\r", "\t", '"', "<", ">", "`", "${", "\r\n", "\t\t", "\n${",
                     '"\n', "<\r\n", '\n"\n']) {
    const value = `${URL}/tree/main/docs${end}/gone.md`;
    assert.deepEqual(paths(row(0, { href: value }), PAYLOAD), [ENDLESS], JSON.stringify(end));
  }
  assert.deepEqual(paths('x="/tree/main/docs\\r\\n/gone.md"', BUNDLE), [ENDLESS]);
  assert.deepEqual(paths('x="/tree/main/docs\\"\\n/gone.md"', BUNDLE), [ENDLESS]);
  // A value's link that stops before its repository's name or route is read on as the browser
  // reads it: one that then reaches this repository and asks otherwise is refused.
  for (const value of [`${URL}\n/tree/main/gone.md`, `${URL}/\n/tree/main/gone.md`,
                       `https://github.com/TinyAssets/\tTinyAssets/blob/main/gone.md`]) {
    assert.deepEqual(paths(row(0, { href: value }), PAYLOAD), [ENDLESS], JSON.stringify(value));
  }
  assert.deepEqual(paths('x="https://github.com/TinyAssets/Tiny\\nAssets/tree/main/x"', BUNDLE),
                   [ENDLESS]);
  // Only an ASCII space ends a value's link short of its text's end: a zero-width no-break
  // space is no word break, and the browser reads on past it (review 6321843352).
  for (const end of ["\ufeff", "\u00a0", "\u2028", '"', '""', '" ', "\u3000"]) {
    const value = `${URL}/tree/main/docs${end}/gone.md`;
    assert.deepEqual(paths(row(0, { href: value }), PAYLOAD), [ENDLESS], JSON.stringify(end));
  }
  // Another repository's link asks nothing of this one, however the browser reads it on.
  assert.deepEqual(paths(row(0, { href: "https://github.com/someone/else/blob/main/a\n/b" }),
                         PAYLOAD), []);
  for (const [value, read] of [[`${URL}/tree/main/docs\n`, "docs"],
                               [`${URL}/tree/main/docs\n next`, "docs"],
                               [`${URL}/tree/main/docs\r\n`, "docs"],
                               [`${URL}/tree/main/docs\r\n next`, "docs"],
                               [`${URL}/tree/main/docs other`, "docs"],
                               [`git clone ${URL}.git\ncd TinyAssets`, ""]]) {
    assert.deepEqual(paths(row(0, { a: value }), PAYLOAD), [read], JSON.stringify(value));
  }
  // A server-rendered href stands in the markup and in the payload. An HTML parser ends an
  // attribute's value only at its quote, so the markup reads on past an LF or a space too, as
  // it must where a client component's href stands in the markup alone (review 6322024572).
  const href = `${URL}/tree/main/docs\n/gone.md`;
  assert.deepEqual(paths(`<a href="${href}">x</a>` + pushed(row(0, ["$", "a", null, { href }]))),
                   [ENDLESS, ENDLESS]);
  for (const end of ["\n", " ", "\t", "\r\n"]) {
    assert.deepEqual(paths(`<a href="${URL}/tree/main/docs${end}/gone.md">x</a>`), [ENDLESS],
                     JSON.stringify(end));
  }
  assert.deepEqual(paths(`<code>git clone ${URL}.git\ncd TinyAssets</code>`), [""]);
});

test("reads or refuses a link as promised, for every end of up to four characters", () => {
  const ends = [""];
  for (const after of ends) {
    if (after.length < 4) ends.push(...ALPHABET.map((each) => after + each));
    assert.deepEqual(read(after), promises(after),
                     JSON.stringify(after));
  }
  assert.equal(ends.length, (ALPHABET.length ** 5 - 1) / (ALPHABET.length - 1));
});

test("reads every character as promised, and as one of the alphabet's reads", () => {
  const places = (each) => [each, each + MORE, MORE + each, each + each, `/${each}`, `${each}/`];
  const signature = (each) => JSON.stringify(places(each).map((after) =>
    read(after).map((links) => links.map((link) =>
      (link.startsWith("docs") ? `docs${link.slice(4).replaceAll(each, MORE)}` : link)))));
  const known = new Set(ALPHABET.map(signature));
  const candidates = [...Array(128).keys()].map((code) => String.fromCharCode(code))
    .concat(["\u00a0", "\u2028", "\ufeff", "\u00e9"]);
  for (const each of candidates) {
    for (const after of places(each)) {
      assert.deepEqual(read(after), promises(after),
                       JSON.stringify(after));
    }
    assert.ok(known.has(signature(each)),
              `${JSON.stringify(each)} reads as no character of the alphabet`);
  }
});

test("reads a link that climbs out and back in as the repository the browser reaches", () => {
  // Climbing out takes more than the enumeration's four characters. A link the browser takes
  // into the repository reads as its resolved URL does; one that names the repository and that
  // the browser takes elsewhere leaves it; another repository's link stays its own.
  for (const start of [URL, `${URL}/tree/main/docs`, "https://github.com/vercel/next.js"]) {
    for (const dots of ["..", "%2e%2e", ".%2e", "%2E."]) {
      for (let levels = 1; levels <= 4; levels += 1) {
        for (const into of [REPO, "TinyAssets/name", "owner/name", "name", "someone/else"]) {
          const link = `${start}${`/${dots}`.repeat(levels)}/${into}/blob/main/docs/x`;
          const reached = new globalThis.URL(link);
          const [, owner, name] = reached.pathname.split("/");
          const expected = `${owner}/${name}`.toLowerCase() === REPO.toLowerCase()
            ? paths(row(0, { href: reached.href }), PAYLOAD)
            : link.toLowerCase().includes(REPO.toLowerCase()) ? ["it leaves the repository"]
              : [];
          assert.deepEqual(paths(row(0, { href: link }), PAYLOAD), expected, link);
        }
      }
    }
  }
});

test("reads a link's host as the URL standard's parser does, or fails it", () => {
  // The path names the repository only once resolved, so only the host can name GitHub.
  const path = "/TinyAssets/x/../TinyAssets/blob/main/gone.md";
  const hosts = ["github.com", "GitHub.com", "GITHUB.COM", "WWW.GitHub.com", "github.com:443",
                 "github.com:8443", "github%2Ecom", "GitHub%2Ecom", "git%68ub.com", "github.com.",
                 "\uff47\uff49\uff54\uff48\uff55\uff42\uff0e\uff43\uff4f\uff4d",
                 "git\u00adhub.com", "github\u3002com", "git\nhub.com"];
  for (const host of hosts) {
    for (const scheme of ["https://", "HTTPS://", "http://", "//", ""]) {
      const link = `${scheme}${host}${path}`;
      const { host: reached } = new globalThis.URL(scheme === "" ? `//${link}` : link,
                                                   "https://site.invalid");
      // A link with no scheme is one only where it spells a host of GitHub's as such, and a
      // link stops at a tab, CR or LF, so one whose host holds one is refused.
      const written = (scheme !== "" || /^(?:www\.)?github\.com(?![\w-])/i.test(host)) &&
                      !/[\t\r\n]/.test(host);
      const expected = written && ["github.com", "www.github.com"].includes(reached)
        ? ["gone.md"] : [UNSEEN];
      assert.deepEqual(paths(row(0, { href: link }), PAYLOAD), expected, JSON.stringify(link));
    }
  }
});

test("reads a value holding JSON as its strings, and refuses one that does not parse", () => {
  const jsonLd = JSON.stringify({ "@graph": [{ license: `${URL}/blob/main/LICENSE` }] });
  const script = ["$", "script", null, { type: "application/ld+json",
                                         dangerouslySetInnerHTML: { __html: jsonLd } }];
  assert.deepEqual(paths(row(0, script), PAYLOAD), ["LICENSE"]);
  assert.deepEqual(paths(row(0, { a: ` ${JSON.stringify({ b: jsonLd })}` }), PAYLOAD),
                   ["LICENSE"]);
  assert.deepEqual(paths(row(0, { a: `{"license":"${URL}/blob/main/LICENSE"},` }), PAYLOAD),
                   [ENDLESS]);
  assert.deepEqual(paths(`x='{"license":"${URL}/blob/main/LICENSE"}'`, BUNDLE), ["LICENSE"]);
  assert.deepEqual(paths(`x='{"${URL}/blob/main/gone.md":"x"}'`, BUNDLE), ["gone.md"]);
  assert.deepEqual(paths('x="/tree/main/docs${x}/gone.md"', BUNDLE), [ENDLESS]);
});

test("reads a page's JSON-LD, its other scripts and a JSON file as their strings", () => {
  const ld = JSON.stringify({ sameAs: [`${URL}/tree/main/docs\\x`] });
  assert.deepEqual(paths(`<script type="application/ld+json">${ld}</script>`), ["docs/x"]);
  assert.deepEqual(paths(ld, { file: "site.webmanifest" }), ["docs/x"]);
  assert.deepEqual(paths('<script>x="".concat(d,"/tree/main/docs/x")+tail</script>'),
                   ["it goes on with a part built in the browser"]);
  assert.deepEqual(paths(`see ${URL}/tree/main/docs\\x`, { file: "llms.txt" }), ["docs/x"]);
});

test("leaves the routes that name no path, and reads no other repository's link", () => {
  const page = [URL, `${URL}.git`, `${URL}/`, `${URL}/pull/2728`,
                `${URL}/releases/download/android-latest/app-debug.apk`,
                "https://api.github.com/repos/x/y"].map((each) => `<p>${each}</p>`).join("");
  assert.deepEqual(linksIn(page, REPO).links.map((each) => Object.keys(each).join()),
                   Array(5).fill("link"));
});

test("fails what names GitHub or the repository outside every link it reads", () => {
  for (const text of ["notgithub.com/TinyAssets/TinyAssets/blob/main/z", "TinyAssets%2fTinyAssets",
                      "repo: tinyassets/TINYASSETS", "\uff34inyAssets/TinyAssets",
                      `https://codeload.github.com/${REPO}/zip/main`, "git\nhub.com/x",
                      `https://tinyassets.io/?u=${URL}`,
                      `https://github.com/login?return_to=/${REPO}/tree/main/x`,
                      `https://github.com/about#${REPO}`]) {
    for (const [code, options] of [[text, { file: "llms.txt" }], [row(0, { a: text }), PAYLOAD],
                                   [`x=${JSON.stringify(text)}`, BUNDLE]]) {
      const found = paths(code, options);
      assert.ok(found.length > 0 && found.every((each) => each === UNSEEN),
                `${options.file}: ${JSON.stringify(text)}: ${found}`);
    }
  }
});

test("cannot read a ref other than main, a route it does not know, or a route with no ref", () => {
  for (const [link, why] of [
    [`${URL}/blob/v1/docs/x`, "it names the ref v1, not main"],
    [`raw.githubusercontent.com/${REPO}/dev/docs/x`, "it names the ref dev, not main"],
    [`raw.githubusercontent.com/${REPO}/docs`, "it names no ref and path on the raw host"],
    [`${URL}/issues/1`, "it is a route of the repository the check does not read"],
    [`${URL}/wiki/Home`, "it is a route of the repository the check does not read"],
    [`${URL}/releases`, "it is a route of the repository the check does not read"],
    [`${URL}/tree`, "its tree route names no ref"],
  ]) {
    assert.deepEqual(paths(link), [why], link);
  }
});

test("reads a bundle's parts of a link, and cannot read one built in the browser", () => {
  const bundle = [
    `d="${URL}",s={desktop:"".concat(d,"/tree/main/desktop-app"),`,
    `plan:\`\${d}/blob/main/docs/architecture.md\`,base:d},`,
    'a="".concat(d,"/blob/main/").concat(p),',
    "b=`${d}/tree/main/${p}`,",
    `c="${URL}/blob/main/"+p,`,
    'e="".concat(d,"/blob/main/docs/").concat(p),',
    `l="https://github.com/zloirock/core-js/blob/v3.38.1/LICENSE"`,
  ].join("");
  const built = "it goes on with a part built in the browser";
  assert.deepEqual(paths(bundle, BUNDLE),
                   ["", "desktop-app", "docs/architecture.md", built, built, built, built]);
  assert.deepEqual(linksIn(bundle, REPO, BUNDLE).foreign, []);
});

test("fails a bundle's link that runs to its text's end when the bundle joins more after", () => {
  const joined = [
    '"".concat(d,"/tree/main/openspec").concat(tail)',
    '"".concat(d,"/tree/main/openspec")+tail',
    '(("/tree/main/openspec")) + tail',
    '"/tree/main/openspec"+tail',
    '"/tree/main/openspec" + tail',
    "`${d}/tree/main/openspec${tail}`",
    '"".concat(d,"/tree/main/openspec",tail)',
    'd.concat("/tree/main/openspec", tail)',
    '"".concat("a\\"b",d,"/tree/main/openspec",tail)',
    "`${d}/tree/main/a${x}`",
    `"${URL}/tree/main/openspec"+tail`,
    `"${URL}".concat(tail)`,
    "x.concat(`${d}/tree/main/openspec`, tail)",
    `d.concat("see ${URL}/tree/main/openspec", tail)`,
    '"".concat(f(d),"/tree/main/openspec",tail)',
    '"".concat((a||b),"/tree/main/openspec",tail)',
    '"".concat(`${d}`,"/tree/main/openspec",tail)',
    `"".concat(d,"${"x".repeat(400)}","/tree/main/openspec",tail)`,
    '(a?"/tree/main/openspec":b)+tail',
    '("/tree/main/openspec"||b).concat(tail)',
    '(0,"/tree/main/openspec")+tail',
    '`${"/tree/main/openspec"}${tail}`',
    '`${"/tree/main/openspec"}/x`',
    '`${"/tree/main/openspec"}`+tail',
    '"/tree/main/openspec".concat()+tail',
    '(x+="/tree/main/openspec")+tail',
    '"".concat(d,"/tree/").concat(r,"/openspec/specs")',
    "`${d}/tree/${r}/x`",
    '"".concat(d,"/wiki/").concat(page)',
    '"tree/main/openspec"+tail',
    '"".concat(d,"/").concat("tree/",r,"/x")',
    // A link the browser reads on to its literal's end, past a tab, CR, LF or mark, goes on
    // into what the bundle joins after it (review 6321843352).
    '"".concat(d,"/tree/main/openspec\\n").concat(tail)',
    "`${d}/tree/main/openspec\n${tail}`",
    `"${URL}/tree/main/openspec\\n"+tail`,
    '"/tree/main/openspec\\t\\r"+tail',
    '"/tree/main/openspec\\""+tail',
    '"https://github.com/TinyAssets/"+"Tiny"+"Assets/tree/main/x"',
  ];
  for (const piece of joined) {
    assert.deepEqual(paths(piece, BUNDLE),
                     ["it goes on with a part built in the browser"], piece);
  }
});

test("reads a bundle's link as whole when nothing is joined after its text", () => {
  for (const [piece, ...want] of [
    ['s={a:"".concat(d,"/tree/main/openspec"),plan:x}', "openspec"],
    ["`${d}/tree/main/a$`", "a$"],
    ['d.concat("/tree/main/openspec")', "openspec"],
    ['"/tree/main/openspec".concat()', "openspec"],
    ['x="".concat(d,"/tree/main")', ""],
    ['s={a:"/tree/main/openspec",b:"/blob/main/LICENSE"}', "openspec", "LICENSE"],
    [`p=JSON.parse('{"repo":"${URL}"}'),q=1`, ""],
    [`"see ${URL}/tree/main/openspec now"+tail`, "openspec"],
    ['x+="/tree/main/openspec"', "openspec"],
    ['a?"/tree/main/openspec":tail', "openspec"],
    ['"/tree/main/openspec"||tail', "openspec"],
    ['u(d,"/tree/main/openspec")', "openspec"],
    ['[d,"/tree/main/openspec",tail].join("")', "openspec"],
    [`[].concat([a,"${URL}/blob/main/LICENSE",x])`, "LICENSE"],
    [`a.concat(b=>[c,"${URL}/blob/main/LICENSE",d])`, "LICENSE"],
    ['`${"/tree/main/openspec"}`', "openspec"],
  ]) {
    assert.deepEqual(paths(piece, BUNDLE), want, piece);
  }
  assert.deepEqual(paths('[d,"tree","main",tail].join("/")', BUNDLE), []);
});

test("cannot read a bundle's route with no ref, or of a kind it does not read", () => {
  const unknown = "it is a route of the repository the check does not read";
  for (const [piece, why] of [
    ['"".concat(d,"/wiki/Home")', unknown],
    ['"".concat(d,"/issues/1")', unknown],
    ['"".concat(d,"/tree")', "its tree route names no ref"],
    ['x="/tree/"', "its tree route names no ref"],
    ['x="/blob"', "its blob route names no ref"],
    ['x="tree/"', "its tree route names no ref"],
    ['x={path:"wiki/Home"}', unknown],
  ]) {
    assert.deepEqual(paths(piece, BUNDLE), [why], piece);
  }
  assert.deepEqual(paths('x="/treehouse",y="/wikis",z="/developers",w="treehouse/x"',
                         BUNDLE), []);
});

test("reads a bundle's route with no slash before it, and no bare route word", () => {
  assert.deepEqual(paths('s=[{label:"Specs",path:"tree/main/docs/gone-spec"}],' +
                         'h="".concat(d,"/").concat(e.path)', BUNDLE),
                   ["docs/gone-spec"]);
  assert.deepEqual(paths('x="search",y="find",z="blob",w="issues",v="tree?x"', BUNDLE),
                   []);
});

test("reads a bundle's text as TypeScript decodes it, a backslash as the browser's /", () => {
  for (const [piece, path] of [
    ['x="/tree/main/docs\\\\new.md"', "docs/new.md"],
    ['x="/tree/main/docs\\"x"', ENDLESS],
    [`x="${URL}/blob/main/docs\\\\nx"`, "docs/nx"],
    ['x="/tree/main/docs\\nx"', ENDLESS],
    ['s={path:"tree\\\\main\\\\x"}', "x"],
    ['x="\\\\tree\\\\main\\\\x"', "x"],
  ]) {
    assert.deepEqual(paths(piece, BUNDLE), [path], piece);
  }
});

test("fails loudly on a bundle that does not parse", () => {
  assert.throws(() => problems([["_next/static/chunks/a.js", `x=("${URL}"`]], REPO, () => true),
                /_next\/static\/chunks\/a\.js:1:\d+: the script does not parse/);
});

test("fails each link it cannot read, each path main does not hold, each other repository", () => {
  const held = (path) => ["", "docs", "docs/x"].includes(path);
  const files = [
    ["index.html", [`${URL}/blob/main/docs/x`, `${URL}/blob/main/docs/gone`, `${URL}/wiki/Home`,
                    "github.com/TinyAssets/Old", "github.com/someone/else.git"]
      .map((each) => `<p>${each}</p>`).join("")],
    ["_next/static/chunks/a.js", `x="".concat(d,"/tree/main/gone"),y="${URL}/blob/main/"+p`],
    ["_next/static/chunks/b.js", 's=[{path:"tree/main/docs/gone-spec"},{a:"blob/main/gone.md"}]'],
    ["developers/index.html", `<a href="${URL}/tree/main/docs\\new.md">`],
    // A sentence ends after a plain file's link; a value's closing punctuation is its path's.
    ["llms.txt", `See ${URL}/blob/main/docs/x.`],
    ["developers/index.txt", row(0, [`${URL}/blob/main/docs/x.`, `${URL}/tree/main/../../../x/y`,
                                    `${URL}/blob/main/docs/gone/../x`,
                                    `${URL}/../name/blob/main/docs/x`,
                                    `${URL}/%2e%2e/name/blob/main/docs/x`])],
    ["hosts/index.html", [`https://GitHub.com/${REPO}/blob/main/gone.md`,
                          `https://GITHUB.COM/${REPO}/blob/main/gone.md`,
                          `https://github.com:443/${REPO}/blob/main/gone.md`,
                          `https://github%2Ecom/${REPO}/blob/main/gone.md`]
      .map((each) => `<a href="${each}">`).join("")],
    // The repository a link names is the one the browser reaches.
    ["_next/static/chunks/c.js",
     'x="https://github.com/vercel/next.js/../../TinyAssets/TinyAssets/blob/main/gone.md"'],
  ];
  assert.deepEqual(problems(files, REPO, held), [
    `index.html: ${URL}/blob/main/docs/gone: main holds no docs/gone`,
    `index.html: ${URL}/wiki/Home: the check cannot read it: it is a route of the repository ` +
    "the check does not read",
    `index.html: names TinyAssets/Old, not platform_repo's ${REPO}`,
    `index.html: names someone/else, not platform_repo's ${REPO}`,
    "_next/static/chunks/a.js: /tree/main/gone: main holds no gone",
    `_next/static/chunks/a.js: ${URL}/blob/main/: the check cannot read it: it goes on with a ` +
    "part built in the browser",
    "_next/static/chunks/b.js: tree/main/docs/gone-spec: main holds no docs/gone-spec",
    "_next/static/chunks/b.js: blob/main/gone.md: main holds no gone.md",
    `developers/index.html: ${URL}/tree/main/docs/new.md: main holds no docs/new.md`,
    `developers/index.txt: ${URL}/blob/main/docs/x.: main holds no docs/x.`,
    `developers/index.txt: ${URL}/tree/main/../../../x/y: the check cannot read it: it leaves ` +
    "the repository",
    `developers/index.txt: ${URL}/../name/blob/main/docs/x: the check cannot read it: it leaves ` +
    "the repository",
    `developers/index.txt: ${URL}/%2e%2e/name/blob/main/docs/x: the check cannot read it: it ` +
    "leaves the repository",
    `hosts/index.html: https://GitHub.com/${REPO}/blob/main/gone.md: main holds no gone.md`,
    `hosts/index.html: https://GITHUB.COM/${REPO}/blob/main/gone.md: main holds no gone.md`,
    `hosts/index.html: https://github.com:443/${REPO}/blob/main/gone.md: main holds no gone.md`,
    `hosts/index.html: https://github%2Ecom/${REPO}/blob/main/gone.md: main holds no gone.md`,
    "_next/static/chunks/c.js: https://github.com/vercel/next.js/../../TinyAssets/TinyAssets/" +
    "blob/main/gone.md: main holds no gone.md",
  ]);
  assert.deepEqual(problems([["index.html", `${URL}/blob/main/docs/x`]], REPO, held), []);
  assert.throws(() => problems([["index.html", "no link"]], REPO, held), /no file links/);
});

test("holds a path git's index lists, a file or a folder, and nothing else", () => {
  // An untracked file of the checkout, as `out/` and `node_modules/` are, is not held.
  const probe = `.untracked-probe-${process.pid}`;
  writeFileSync(resolve(here, probe), "");
  try {
    const held = indexHolds(resolve(here, "../../.."));
    for (const path of ["", "LICENSE", "WebSite", "WebSite/site-react/package.json"]) {
      assert.equal(held(path), true, path);
    }
    for (const path of [`WebSite/site-react/scripts/${probe}`, "WebSite/site-react/out", "Web"]) {
      assert.equal(held(path), false, path);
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
