import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { indexHolds, linksIn, problems, repositoryOf } from "./repo-links.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = "TinyAssets/TinyAssets";
const URL = `https://github.com/${REPO}`;
const paths = (text, options) => linksIn(text, REPO, options).links.map((each) =>
  each.path ?? each.unread ?? "");

test("reads a page's link to main in each form, by its path from the root", () => {
  const page = [
    `<a href="${URL}/tree/main/docs/x">`, `${URL}/blob/main/docs/x#part`,
    `"${URL}/raw/main/docs/x?plain=1"`, `${URL}/edit/main/docs/x ${URL}/commits/main/docs/x`,
    `${URL}/blame/main/docs/x/`, `http://www.github.com/${REPO}/blob/main/docs/x`,
    `github.com/${REPO}/tree/main/docs/x.`, `href="//github.com/${REPO}/blob/main/docs/x"`,
    `https://raw.githubusercontent.com/${REPO}/refs/heads/main/docs/x`,
    `raw.githubusercontent.com/${REPO}/main/docs/x`, `${URL}/blob/main/a%20b.md`,
    `${URL}/tree/main`,
  ].join("\n");
  assert.deepEqual(paths(page), [...Array(11).fill("docs/x"), "a b.md", ""]);
});

test("reads every character a path holds, and ends a link at an escape in a page's strings", () => {
  for (const [page, path] of [
    [`${URL}/blob/main/docs/a(1).md`, "docs/a(1).md"],
    [`${URL}/blob/main/docs/x,y;z[1]{2}'q`, "docs/x,y;z[1]{2}'q"],
    [`${URL}/blob/main/docs/x\\y`, "docs/x\\y"],
    [`\\"href\\":\\"${URL}/blob/main/docs/x\\"`, "docs/x"],
    [`[\\\\\\"${URL}/blob/main/docs/x\\\\\\"]`, "docs/x"],
    [`git clone ${URL}.git\\ncd TinyAssets`, ""],
    [`<a href="${URL}/blob/main/docs/x">${URL}/blob/main/docs/x</a>`, "docs/x"],
  ]) {
    assert.equal(paths(page)[0], path, page);
  }
});

test("leaves the routes that name no path, and reads no other repository's link", () => {
  const page = `${URL} ${URL}.git ${URL}/ ${URL}/pull/2728 ` +
               `${URL}/releases/download/android-latest/app-debug.apk ` +
               "https://api.github.com/repos/x/y notgithub.com/TinyAssets/TinyAssets/blob/main/z";
  assert.deepEqual(linksIn(page, REPO).links.map((each) => Object.keys(each).join()),
                   Array(5).fill("link"));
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
  assert.deepEqual(paths(bundle, { bundle: true }),
                   ["", "desktop-app", "docs/architecture.md", built, built, built, built]);
  assert.deepEqual(linksIn(bundle, REPO, { bundle: true }).foreign, []);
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
  ];
  for (const piece of joined) {
    assert.deepEqual(paths(piece, { bundle: true }),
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
    assert.deepEqual(paths(piece, { bundle: true }), want, piece);
  }
  assert.deepEqual(paths('[d,"tree","main",tail].join("/")', { bundle: true }), []);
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
    assert.deepEqual(paths(piece, { bundle: true }), [why], piece);
  }
  assert.deepEqual(paths('x="/treehouse",y="/wikis",z="/developers",w="treehouse/x"',
                         { bundle: true }), []);
});

test("reads a bundle's route with no slash before it, and no bare route word", () => {
  assert.deepEqual(paths('s=[{label:"Specs",path:"tree/main/openspec/specs"}],' +
                         'h="".concat(d,"/").concat(e.path)', { bundle: true }),
                   ["openspec/specs"]);
  assert.deepEqual(paths('x="search",y="find",z="blob",w="issues",v="tree?x"', { bundle: true }),
                   []);
});

test("reads every backslash of a bundle's text into the path, which TypeScript decoded", () => {
  for (const [piece, path] of [
    ['x="/tree/main/docs\\\\new.md"', "docs\\new.md"],
    ['x="/tree/main/docs\\"x"', "docs"],
    [`x="${URL}/blob/main/docs\\\\nx"`, "docs\\nx"],
    ['x="/tree/main/docs\\nx"', "docs"],
  ]) {
    assert.deepEqual(paths(piece, { bundle: true }), [path], piece);
  }
});

test("fails loudly on a bundle that does not parse", () => {
  assert.throws(() => problems([["_next/static/chunks/a.js", `x=("${URL}"`]], REPO, () => true),
                /_next\/static\/chunks\/a\.js:1:\d+: the bundle does not parse/);
});

test("fails each link it cannot read, each path main does not hold, each other repository", () => {
  const held = (path) => ["", "docs", "docs/x"].includes(path);
  const files = [
    ["index.html", `${URL}/blob/main/docs/x ${URL}/blob/main/docs/gone ${URL}/wiki/Home ` +
                   "github.com/TinyAssets/Old and github.com/someone/else.git"],
    ["_next/static/chunks/a.js", `x="".concat(d,"/tree/main/gone"),y="${URL}/blob/main/"+p`],
    ["_next/static/chunks/b.js", 's=[{path:"tree/main/openspec/specs"},{a:"blob/main/gone.md"}]'],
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
    "_next/static/chunks/b.js: tree/main/openspec/specs: main holds no openspec/specs",
    "_next/static/chunks/b.js: blob/main/gone.md: main holds no gone.md",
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
