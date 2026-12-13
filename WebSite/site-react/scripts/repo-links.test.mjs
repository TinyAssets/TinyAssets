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
const NO_READER = "there is no reader for this kind of file";
const BUILT = "it goes on with a part built in the browser";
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
    `raw.githubusercontent.com/${REPO}/main/docs/x`, `${URL}/tree/main`,
  ].map((each) => `<p>${each}</p>`).join("\n");
  assert.deepEqual(paths(page), [...Array(11).fill("docs/x"), ""]);
  // Closing punctuation is the path's, as in an href, in every kind of text.
  assert.deepEqual(paths(`<a href="${URL}/blob/main/docs/x.">`), ["docs/x."]);
  assert.deepEqual(paths(`See ${URL}/blob/main/docs/x.\n`, { file: "llms.txt" }), ["docs/x."]);
  assert.deepEqual(paths(`<a href="${URL}/blob/main/docs/x">${URL}/blob/main/docs/x</a>`),
                   ["docs/x", "docs/x"]);
});

test("refuses a link holding any character outside the alphabet, read in the raw markup", () => {
  for (const page of [
    `${URL}/blob/main/docs/a(1).md`, `${URL}/blob/main/docs/x,y;z[1]{2}'q`,
    `${URL}/blob/main/a%20b.md`, `<a href="${URL}/tree/main/docs\\new.md">`,
    `<a href="${URL}/blob/main/a&amp;b.md">`, `<a title="${URL}/blob/main/docs/x&quot;">`,
    `<a href="${URL}/blob/main/docs&#x5C;y&#47;z">`, `<a href="${URL}/blob/main/docs/\u00e9">`,
    // An HTML parser decodes an entity after it ends an attribute's value, so the browser keeps
    // a quote or a `<` written as one in the href (review 6322209546).
    `<a href="${URL}/tree/main/docs&quot;/gone.md">`,
    `<a href="${URL}/tree/main/docs&#60;/gone.md">`,
    `<a href="${URL}/tree/main/docs&lt;/gone.md">`, `<a href="${URL}/tree/main/docs&gt;/gone.md">`,
  ]) {
    assert.deepEqual(paths(page.startsWith("<") ? page : `<p>${page}</p>`), [ENDLESS], page);
  }
});

test("reads a page's payload as Next writes it, inline and in its index.txt", () => {
  const rows = row(0, ["$", "a", null, { href: `${URL}/tree/main/docs/new.md` }]) +
               row(1, { children: [`git clone ${URL}.git`, "\ncd TinyAssets"] }) +
               `:HL${JSON.stringify(["/_next/static/css/a.css", "style"])}\n` +
               `2:I${JSON.stringify([3703, [], "default"])}\n` + row(3, { path: "tree/main/x" });
  assert.deepEqual(paths(rows, PAYLOAD), ["docs/new.md", "", "x"]);
  assert.deepEqual(paths(`<p>page</p>${pushed(rows)}`), ["docs/new.md", "", "x"]);
  const text = `→ "1" 2:{ ${URL}/tree/main/docs/new.md`;
  assert.deepEqual(paths(`1:T${Buffer.byteLength(text).toString(16)},${text}` +
                         row(2, `${URL}/blob/main/LICENSE`), PAYLOAD), ["docs/new.md", "LICENSE"]);
  for (const bad of ["<html>", '"no id"\n', '0:{"href":', `1:T99,${URL}`]) {
    assert.throws(() => paths(bad, PAYLOAD), /does not parse/, bad);
  }
  assert.throws(() => paths("<script>self.__next_f.push([1, '0:{'])</script>"), /does not parse/);
});

/** The strict rule's alphabet, written here by hand: letters, digits and `-._~/?#=`. */
const PLAIN = /^[A-Za-z0-9\-._~/?#=]*/;
/**
 * What the check promises for a link to `docs` followed by `rest`, the rest of its text, in a
 * text whose ends are `ends`. Its own prose rule, written here by hand: the link runs over the
 * alphabet (`PLAIN`) and must end there, at the text's end or at one of `ends`, or it is
 * refused; its path is where the URL standard's parser (Node's `URL`) takes the browser, with no
 * trailing `/`.
 */
function promised(rest, ends) {
  const [run] = PLAIN.exec(rest);
  const next = rest[run.length];
  if (next !== undefined && !ends.includes(next)) {
    return ENDLESS;
  }
  const tree = `/${REPO}/tree/main`;
  const { pathname } = new globalThis.URL(`${URL}/tree/main/docs${run}`);
  assert.ok(pathname.startsWith(tree), pathname);
  return pathname.slice(tree.length + 1).replace(/\/+$/, "");
}

/**
 * The kinds of text a link to `docs` and `after` is read in, each as the check reads it, with
 * the rest of its text after `after` and its ends, written by hand: a payload's value, which
 * only its text's end ends; an attribute's value a quote opens, which only its quote ends; an
 * element's text, which only a tag's `<` ends; and a plain file, which a space or a line feed
 * ends.
 */
const KINDS = [
  [(after) => paths(row(0, { href: `${URL}/tree/main/docs${after}` }), PAYLOAD), "", ""],
  [(after) => paths(`<a href="${URL}/tree/main/docs${after}">x</a>`), '">x</a>', '"'],
  [(after) => paths(`<p>see ${URL}/tree/main/docs${after}</p>`), "</p>", "<"],
  [(after) => paths(`see ${URL}/tree/main/docs${after}`, { file: "llms.txt" }), "", " \n"],
];
const read = (after) => KINDS.map(([reads]) => reads(after));
const promises = (after) => KINDS.map(([, rest, ends]) => [promised(after + rest, ends)]);
/**
 * Every character the check (`CHARACTERS`) reads a link by, and three it does not: a letter
 * (`x`), an entity's `&` and a backslash, which the URL standard's parser reads as `/`.
 */
const ALPHABET = [...new Set([...CHARACTERS.LINK, ...Object.values(CHARACTERS.ENDS).join(""),
                              ...CHARACTERS.MARKS, "x", "&", "\\"])];
/** A character no candidate is, standing for "more" around a candidate. */
const MORE = "\ue001";

test("reads or refuses a link as promised, for every end of up to four characters", () => {
  const ends = [""];
  for (const after of ends) {
    if (after.length < 4) ends.push(...ALPHABET.map((each) => after + each));
    assert.deepEqual(read(after), promises(after), JSON.stringify(after));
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
    .concat(["\u00a0", "\u2028", "\ufeff", "\u00e9", "\u3000"]);
  for (const each of candidates) {
    for (const after of places(each)) {
      assert.deepEqual(read(after), promises(after), JSON.stringify(after));
    }
    assert.ok(known.has(signature(each)),
              `${JSON.stringify(each)} reads as no character of the alphabet`);
  }
});

test("refuses a link that stops short of an end of its kind of text", () => {
  // In a value, only its text's end ends a link.
  for (const end of ["\n", "\r", "\t", " ", '"', "<", ">", "`", "${", "\r\n", "\t\t", "\n${",
                     '"\n', "<\r\n", '\n"\n', "\ufeff", "\u00a0", "\u2028", '""', '" ', "\u3000",
                     "&quot;", "%22", "\\"]) {
    const value = `${URL}/tree/main/docs${end}/gone.md`;
    assert.deepEqual(paths(row(0, { href: value }), PAYLOAD), [ENDLESS], JSON.stringify(end));
  }
  for (const value of [`${URL}/tree/main/docs\n`, `${URL}/tree/main/docs\n next`,
                       `${URL}/tree/main/docs\r\n`, `${URL}/tree/main/docs other`,
                       `git clone ${URL}.git\ncd TinyAssets`, `${URL}\n/tree/main/gone.md`,
                       `${URL}/\n/tree/main/gone.md`,
                       "https://github.com/TinyAssets/\tTinyAssets/blob/main/gone.md",
                       // Every GitHub link is held to the rule: one that stops inside its owner
                       // names no repository of this org, and the browser reads it on into this
                       // one.
                       "https://github.com/Tiny\nAssets/TinyAssets/tree/main/x",
                       "https://github.com/someone/else/blob/main/a\n/b"]) {
    assert.deepEqual(paths(row(0, { a: value }), PAYLOAD), [ENDLESS], JSON.stringify(value));
  }
  for (const piece of ['x="/tree/main/docs\\r\\n/gone.md"', 'x="/tree/main/docs\\"\\n/gone.md"',
                       'x="https://github.com/TinyAssets/Tiny\\nAssets/tree/main/x"',
                       '"".concat(d,"/tree/main/openspec\\n").concat(tail)',
                       "`${d}/tree/main/openspec\n${tail}`", `"${URL}/tree/main/openspec\\n"+tail`,
                       '"/tree/main/openspec\\t\\r"+tail', '"/tree/main/openspec\\""+tail',
                       `"see ${URL}/tree/main/openspec now"+tail`, "`${d}/tree/main/a$`"]) {
    assert.deepEqual(paths(piece, BUNDLE), [ENDLESS], piece);
  }
  // A link a quote opens is an attribute's value, which only its quote ends: an HTML parser keeps
  // an LF, a space or a `<` inside it, as it must where a client component's href stands in
  // the markup alone (review 6322024572). Any other link in markup is an element's text, which
  // only a tag ends. A server-rendered href stands in the markup and in the payload.
  const href = `${URL}/tree/main/docs\n/gone.md`;
  assert.deepEqual(paths(`<a href="${href}">x</a>` + pushed(row(0, ["$", "a", null, { href }]))),
                   [ENDLESS, ENDLESS]);
  for (const end of ["\n", " ", "\t", "\r\n", "<x", "'"]) {
    assert.deepEqual(paths(`<a href="${URL}/tree/main/docs${end}/gone.md">x</a>`), [ENDLESS],
                     JSON.stringify(end));
  }
  for (const page of [`<p>${URL}/tree/main/docs"x</p>`, `<p>${URL}/tree/main/docs x</p>`,
                      `<p>${URL}/tree/main/docs\nx</p>`, `<a href='${URL}/tree/main/docs'>x</a>`,
                      `<code>git clone ${URL}.git\ncd TinyAssets</code>`]) {
    assert.deepEqual(paths(page), [ENDLESS], page);
  }
  // The developers page writes the clone command's URL as its own child, which React ends with
  // a comment in the markup and as its own string in the payload.
  assert.deepEqual(paths(`<code>git clone ${URL}.git<!-- -->\ncd TinyAssets</code>`), [""]);
  // A plain file ends a link at a space or a line feed, and at nothing else.
  for (const [text, want] of [[`see ${URL}/tree/main/docs here`, "docs"],
                              [`see ${URL}/tree/main/docs\nnext`, "docs"],
                              [`see ${URL}/tree/main/docs\r\nnext`, ENDLESS],
                              [`see ${URL}/tree/main/docs\\x`, ENDLESS],
                              [`(see ${URL}/tree/main/docs)`, ENDLESS],
                              [`see ${URL}/tree/main/docs, then`, ENDLESS]]) {
    assert.deepEqual(paths(text, { file: "llms.txt" }), [want], JSON.stringify(text));
  }
});

test("reads a link that climbs out and back in as the repository the browser reaches", () => {
  // Climbing out takes more than the enumeration's four characters. A link the browser takes
  // into the repository reads as its resolved URL does; one that names the repository and that
  // the browser takes elsewhere leaves it; another repository's link stays its own. A `%xx` is
  // outside the alphabet, so a link climbing by one is refused.
  for (const start of [URL, `${URL}/tree/main/docs`, "https://github.com/vercel/next.js"]) {
    for (const dots of ["..", "%2e%2e", ".%2e", "%2E."]) {
      for (let levels = 1; levels <= 4; levels += 1) {
        for (const into of [REPO, "TinyAssets/name", "owner/name", "name", "someone/else"]) {
          const link = `${start}${`/${dots}`.repeat(levels)}/${into}/blob/main/docs/x`;
          const reached = new globalThis.URL(link);
          const [, owner, name] = reached.pathname.split("/");
          const expected = link.includes("%") ? [ENDLESS]
            : `${owner}/${name}`.toLowerCase() === REPO.toLowerCase()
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
                 "git\u00adhub.com", "github\u3002com", "git\nhub.com", "user@github.com"];
  for (const host of hosts) {
    for (const scheme of ["https://", "HTTPS://", "http://", "//", ""]) {
      const link = `${scheme}${host}${path}`;
      // A link with no scheme starts only where a host of GitHub's stands as such. Its plain run
      // is read: where the parser takes that to GitHub, the link must run plain to its end.
      const start = scheme !== "" ? 0
        : host.search(/(?<![\w.-])(?:www\.)?github\.com(?![\w-])/i);
      const written = `${host.slice(start)}${path}`;
      const [run] = PLAIN.exec(written);
      let reached;
      try {
        reached = new globalThis.URL(`https://${run}`).host;
      } catch {}
      const expected = start < 0 || !["github.com", "www.github.com"].includes(reached) ? [UNSEEN]
        : run === written ? ["gone.md"] : [ENDLESS];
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

test("reads each file by the reader its extension names, and fails one it has none for", () => {
  const ld = JSON.stringify({ sameAs: [`${URL}/tree/main/docs/x`] });
  assert.deepEqual(paths(`<script type="application/ld+json">${ld}</script>`), ["docs/x"]);
  assert.deepEqual(paths(ld, { file: "site.webmanifest" }), ["docs/x"]);
  assert.deepEqual(paths(ld, { file: "feed.json" }), ["docs/x"]);
  assert.deepEqual(paths('<script>x="".concat(d,"/tree/main/docs/x")+tail</script>'), [BUILT]);
  assert.deepEqual(paths(`see ${URL}/tree/main/docs/x`, { file: "llms.txt" }), ["docs/x"]);
  // A browser renders an SVG as markup, where only its quote ends an attribute's value (review
  // 6322209546).
  for (const end of [" ", "\n"]) {
    assert.deepEqual(paths(`<svg><a href="${URL}/tree/main/docs${end}/gone.md"/></svg>`,
                           { file: "icon.svg" }), [ENDLESS], JSON.stringify(end));
  }
  assert.deepEqual(paths(`<svg><a href="${URL}/tree/main/docs/x"/></svg>`, { file: "icon.svg" }),
                   ["docs/x"]);
  // A file no reader names fails where it names GitHub or the repository, and passes where it
  // names neither.
  for (const file of ["a.css", "CNAME", ".nojekyll", "docs.md", "page.HTML"]) {
    assert.deepEqual(paths(`a{background:url(${URL}/raw/main/x.png)}`, { file }),
                     [NO_READER, NO_READER], file);
    assert.deepEqual(paths("tinyassets.io", { file }), [], file);
  }
  assert.deepEqual(paths(`${URL}/blob/main/x`, { file: "icon.png" }), []);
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
  // Markup is read raw, and the backstop spells its entities as the browser shows them.
  assert.deepEqual(paths("<p>github&#46;com/TinyAssets&#x2F;TinyAssets</p>"), [UNSEEN, UNSEEN]);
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
  assert.deepEqual(paths(bundle, BUNDLE),
                   ["", "desktop-app", "docs/architecture.md", BUILT, BUILT, BUILT, BUILT]);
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
    // Built in the browser, whichever repository the part names (review 6321843352).
    '"https://github.com/TinyAssets/"+"Tiny"+"Assets/tree/main/x"',
  ];
  for (const piece of joined) {
    assert.deepEqual(paths(piece, BUNDLE), [BUILT], piece);
  }
});

test("reads a bundle's link as whole when nothing is joined after its text", () => {
  for (const [piece, ...want] of [
    ['s={a:"".concat(d,"/tree/main/openspec"),plan:x}', "openspec"],
    ['d.concat("/tree/main/openspec")', "openspec"],
    ['"/tree/main/openspec".concat()', "openspec"],
    ['x="".concat(d,"/tree/main")', ""],
    ['s={a:"/tree/main/openspec",b:"/blob/main/LICENSE"}', "openspec", "LICENSE"],
    [`p=JSON.parse('{"repo":"${URL}"}'),q=1`, ""],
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

test("reads a bundle's text as TypeScript decodes it, and refuses a backslash in a link", () => {
  for (const [piece, path] of [
    ['x="/tree/main/docs\\u002fx"', "docs/x"],
    ['x="/tree/main/docs\\\\new.md"', ENDLESS],
    ['x="/tree/main/docs\\"x"', ENDLESS],
    [`x="${URL}/blob/main/docs\\\\nx"`, ENDLESS],
    ['x="/tree/main/docs\\nx"', ENDLESS],
    ['s={path:"tree\\\\main\\\\x"}', ENDLESS],
    ['x="\\\\tree\\\\main\\\\x"', ENDLESS],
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
    ["icon.svg", `<svg><a href="${URL}/tree/main/docs /gone.md"/></svg>`],
    ["a.css", `a{background:url(${URL}/raw/main/x.png)}`],
  ];
  assert.deepEqual(problems(files, REPO, held), [
    `index.html: ${URL}/blob/main/docs/gone: main holds no docs/gone`,
    `index.html: ${URL}/wiki/Home: the check cannot read it: it is a route of the repository ` +
    "the check does not read",
    `index.html: names TinyAssets/Old, not platform_repo's ${REPO}`,
    `index.html: names someone/else, not platform_repo's ${REPO}`,
    "_next/static/chunks/a.js: /tree/main/gone: main holds no gone",
    `_next/static/chunks/a.js: ${URL}/blob/main/: the check cannot read it: ${BUILT}`,
    "_next/static/chunks/b.js: tree/main/docs/gone-spec: main holds no docs/gone-spec",
    "_next/static/chunks/b.js: blob/main/gone.md: main holds no gone.md",
    `developers/index.html: ${URL}/tree/main/docs\\new.md: the check cannot read it: ${ENDLESS}`,
    `llms.txt: ${URL}/blob/main/docs/x.: main holds no docs/x.`,
    `developers/index.txt: ${URL}/blob/main/docs/x.: main holds no docs/x.`,
    `developers/index.txt: ${URL}/tree/main/../../../x/y: the check cannot read it: it leaves ` +
    "the repository",
    `developers/index.txt: ${URL}/../name/blob/main/docs/x: the check cannot read it: it leaves ` +
    "the repository",
    `developers/index.txt: ${URL}/%2e%2e/name/blob/main/docs/x: the check cannot read it: ` +
    ENDLESS,
    `hosts/index.html: https://GitHub.com/${REPO}/blob/main/gone.md: main holds no gone.md`,
    `hosts/index.html: https://GITHUB.COM/${REPO}/blob/main/gone.md: main holds no gone.md`,
    `hosts/index.html: https://github.com:443/${REPO}/blob/main/gone.md: the check cannot read ` +
    `it: ${ENDLESS}`,
    `hosts/index.html: github.com: the check cannot read it: ${UNSEEN}`,
    `hosts/index.html: tinyassets/tinyassets: the check cannot read it: ${UNSEEN}`,
    "_next/static/chunks/c.js: https://github.com/vercel/next.js/../../TinyAssets/TinyAssets/" +
    "blob/main/gone.md: main holds no gone.md",
    `icon.svg: ${URL}/tree/main/docs: the check cannot read it: ${ENDLESS}`,
    `a.css: github.com: the check cannot read it: ${NO_READER}`,
    `a.css: tinyassets/tinyassets: the check cannot read it: ${NO_READER}`,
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
