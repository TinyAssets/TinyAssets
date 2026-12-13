/**
 * The site's links into this repository (`WebSite/site-react`): a link to a path on main, which
 * GitHub serves only while the tree holds it. So each names a path the checkout holds, read
 * against the tree as a link checker's offline mode reads local links, and a reference to the
 * repository the guard cannot read to a literal path fails it (Fact 8). Here, not in the site's
 * own tests, which run only at its deploy, after a merge: this runs on every pull request, and
 * in the cutover's dry run on the manifest's tree.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { treeFiles } from "../kit/sources";
import { REPO } from "../paths";

const SITE_ROOT = join(REPO, "WebSite", "site-react");

// The site's own records, loaded by a computed path as the kit's `ruleLists` loads a rules file:
// the legal record (`legal-info.json`, through `lib/legal.ts`) and `SITE` (`lib/site.ts`), which
// builds every repository link of its own from the record's `platform_repo`.
type Loaded = Readonly<Record<string, unknown>>;
const { legal } = await import(join(SITE_ROOT, "lib", "legal.ts")) as { legal: Loaded };
const { SITE } = await import(join(SITE_ROOT, "lib", "site.ts")) as { SITE: Loaded };

/**
 * The folders the site publishes and builds its pages from: its own, and the source of each
 * package it takes from this repository (a `file:` dependency of its `package.json`: the design
 * system, whose `build.mjs` bundles `src` into the `dist` that `next.config.mjs` transpiles).
 */
const DEPENDENCIES = (JSON.parse(readFileSync(join(SITE_ROOT, "package.json"), "utf8")) as
                      { dependencies: Readonly<Record<string, string>> }).dependencies;
const PUBLISHED = [
  ...["app", "components", "lib", "public"].map((folder) => join(SITE_ROOT, folder)),
  ...Object.values(DEPENDENCIES).flatMap((spec) => spec.startsWith("file:")
    ? [join(SITE_ROOT, spec.slice("file:".length), "src")] : []),
].map((folder) => relative(REPO, folder));

/** Each string the site names `SITE.<field>` or `legal.<field>`, by that name. */
function named(prefix: string, value: unknown): [string, string][] {
  return typeof value === "string" ? [[prefix, value]]
    : value !== null && typeof value === "object"
      ? Object.entries(value).flatMap(([key, each]) => named(`${prefix}.${key}`, each)) : [];
}
const NAMES: ReadonlyMap<string, string> = new Map([...named("SITE", SITE),
                                                    ...named("legal", legal)]);

/** The repository, the legal record's `platform_repo`, and its owner and name. */
const REPOSITORY = NAMES.get("legal.platform_repo") ?? "";
const NAMED = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/.exec(REPOSITORY)?.[1];
if (NAMED === undefined) {
  throw new Error(`platform_repo is not a GitHub repository's URL: ${REPOSITORY}`);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The repository written out, however a URL to it is spelled (with or without a scheme or
 * `www.`, on GitHub or its raw host), then what the URL goes on with, up to where it ends.
 */
const WRITTEN = new RegExp(String.raw`(?:https?://)?(?:www\.)?` +
                           String.raw`(github\.com|raw\.githubusercontent\.com)/` +
                           String.raw`${escape(NAMED)}(?:\.git)?(?![\w.-])` +
                           String.raw`([^\s"'\x60<>()[\]{}$,;#?]*)`, "g");
/** Whether a value is a URL into the repository. */
const intoRepository = (value: string) => new RegExp(`^${WRITTEN.source}`).test(value);

/** A GitHub repository a text names, by its owner and name. */
const REPOSITORIES = /\b(?:github\.com|raw\.githubusercontent\.com)\/([\w.-]+\/[\w.-]+)/g;

/**
 * Where a string into the repository may stand whole, by the characters on either side of it:
 * a JSX expression, an array's element at either end, an object's value. A declaration's value
 * stands whole too (`const base = SITE.repo;`), and the guard follows the name it declares
 * through the file, unless the file exports it, to be read where the guard cannot follow it.
 */
const WHOLE: readonly (readonly [string, string])[] = [
  ["{", "}"], ["[", "]"], ["[", ","], [",", "]"], [":", ","], [":", "}"]];
const DECLARED = /(?<!\bexport\s+)\b(?:const|let|var)\s+\w+\s*=$/;

/** What a file reads of the repository: each path of main it links to, and what it cannot read. */
interface Read {
  readonly paths: string[];
  readonly unread: string[];
}

/**
 * What `text` reads of the repository. A `SITE` or `legal` string into it, or a `const` that
 * holds one, is written out where a template (`${SITE.repo}/x`) or a concatenation
 * (`SITE.repo + "/x"`) goes on from it; anywhere else it stands whole (`WHOLE`). Every URL into
 * the repository, so written out, links its path of main when it has one, and ends at a space,
 * a bracket, a query or a quote that nothing is added to. Anything else is unread: a URL that
 * goes on with a computed part, a member of one of those strings or one used in an expression,
 * and the records taken whole (`= SITE`, `SITE[`). An object's key that shares a name
 * (`{ repo: repo }`) is not a use of it.
 */
function read(text: string): Read {
  const unread: string[] = [];
  const values = new Map([...NAMES].filter(([, value]) => intoRepository(value)));
  for (const [, id, from] of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*([\w.]+)\s*;/g)) {
    const value = values.get(from!);
    if (value !== undefined) {
      values.set(id!, value);
    }
  }
  // A record's string by its name wherever it stands (`site.SITE.repo` too, to be refused); a
  // declared name only where it is not a member of something else (`pkg.repo`).
  const alternatives = (keys: string[]) =>
    keys.sort((a, b) => b.length - a.length).map(escape).join("|") || "(?!)";
  const records = [...values.keys()].filter((key) => NAMES.has(key));
  const declared = [...values.keys()].filter((key) => !NAMES.has(key));
  const name = String.raw`(?:\b(?:${alternatives(records)})|` +
               String.raw`(?<![\w.])(?:${alternatives(declared)}))(?!\w)`;
  const written = text
    .replace(new RegExp(String.raw`\$\{\s*(${name})\s*\}`, "g"), (_, each: string) =>
      values.get(each)!)
    .replace(new RegExp(String.raw`(${name})\s*\+\s*["'\x60]`, "g"), (_, each: string) =>
      values.get(each)!);
  for (const use of written.matchAll(new RegExp(String.raw`${name}(\.\w+)?`, "g"))) {
    const before = written.slice(0, use.index).trimEnd();
    const after = written.slice(use.index + use[0].length).trimStart();
    const whole = WHOLE.some(([open, close]) => before.endsWith(open) && after.startsWith(close))
      || (DECLARED.test(before) && after.startsWith(";"));
    const declaring = /\b(?:const|let|var)$/.test(before);
    const key = use[1] === undefined && /[{,]$/.test(before) && after.startsWith(":");
    if (!declaring && !key && (use[1] !== undefined || !whole)) {
      unread.push(`${use[0]} ${after.slice(0, 20)}`.trim());
    }
  }
  unread.push(...[...written.matchAll(
    /=\s*\b(?:SITE|legal)\b(?![\w.])|\b(?:SITE|legal)\s*\[|\b(?:SITE|legal)\s+as\b/g)]
    .map(([each]) => each));
  const paths: string[] = [];
  for (const url of written.matchAll(WRITTEN)) {
    const [all, host, rest] = url as unknown as [string, string, string];
    const next = written.slice(url.index + all.length);
    if (/^(?:[$}]|["'\x60]\s*\+)/.test(next)) {
      unread.push(all + next.slice(0, 12));
      continue;
    }
    const main = host === "github.com" ? /^\/[\w-]+\/main\/(.+)$/
      : /^(?:\/refs\/heads)?\/main\/(.+)$/;
    const path = main.exec(rest)?.[1]!.replace(/[.:]+$/, "");
    if (path !== undefined && path !== "") {
      paths.push(path);
    }
  }
  return { paths, unread };
}

/** Whether the checkout holds `path`, a file or a folder, as git lists the tree. */
const holds = (path: string): boolean =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", path],
               { cwd: REPO, encoding: "utf8" }) !== "";

/**
 * How `files` (path, text) are not tied to the tree and the record: each reference to the
 * repository the guard cannot read to a literal path, each link to a path of main the tree does
 * not hold, and each GitHub repository named that is not `platform_repo`'s.
 */
const problems = (files: Iterable<readonly [string, string]>): string[] =>
  [...files].flatMap(([file, text]) => {
    const { paths, unread } = read(text);
    return [
      ...unread.map((each) => `${file} builds a repository link the guard cannot read: ${each}`),
      ...paths.filter((path) => !holds(path))
        .map((path) => `${file} links ${path}, which the tree does not hold`),
      ...[...text.matchAll(REPOSITORIES)].map(([, repository]) => repository!)
        .filter((repository) => repository.replace(/\.git$/, "") !== NAMED)
        .map((repository) => `${file} names ${repository}, not platform_repo's ${NAMED}`),
    ];
  });

/** A link to `path` of main in each form the guard reads, ten links. */
const forms = (path: string): string[] => [
  `${REPOSITORY}/tree/main/${path}`,
  `href={\`\${SITE.repo}/blob/main/${path}\`}`,
  `license: \`\${legal.platform_repo}/raw/main/${path}\``,
  `\${SITE.repo}/edit/main/${path} \${ SITE.repo }/commits/main/${path}`,
  `SITE.repo + "/blob/main/${path}"`,
  `const repo = SITE.repo;\nconst S = { repo: repo, x: \`\${repo}/blob/main/${path}\` };`,
  `http://www.github.com/${NAMED}/blob/main/${path} github.com/${NAMED}/tree/main/${path}`,
  `https://raw.githubusercontent.com/${NAMED}/refs/heads/main/${path}`,
];

describe("the site's links into the repository", () => {
  it("reads a link to main in each form, by its path from the root", () => {
    expect(read(`${forms("docs/x").join("\n")}\n` +
                `a ${REPOSITORY}/tree/main/docs/y.\n` +
                `"${REPOSITORY}/blob/main/a/b.md#c" ${REPOSITORY}/pull/1 ` +
                `${REPOSITORY}/tree/branch/d ${REPOSITORY}/releases/download/main-x/e.apk ` +
                "`${SITE.designSystem}/README.md` `git clone ${SITE.repo}.git` " +
                "href={SITE.repo} sameAs: [SITE.repo], url: SITE.proof.pr }\n" +
                "https://github.com/someone/else/tree/main/g"))
      .toEqual({ paths: [...Array(10).fill("docs/x"), "docs/y", "a/b.md",
                         "WebSite/design-system/README.md"], unread: [] });
  });

  it("refuses each reference to the repository it cannot read to a literal path", () => {
    for (const each of [
      "href={`${SITE.repo}/blob/main/${path}`}",
      'SITE.repo + "/blob/main/" + path',
      "SITE.repo + path",
      "const base = SITE.repo;\nconst url = `${base}${tail}`;",
      'const name = SITE.repo.replace("https://", "");',
      "<span>{SITE.repo.length}</span>",
      "join(SITE.repo, path)",
      "[a, SITE.repo, b]",
      "const url = open ? SITE.repo : other;",
      "let base;\nbase = SITE.repo;",
      "export const base = SITE.repo;",
      "href={site.SITE.repo}",
      'import { SITE as S } from "../lib/site";',
      "const { repo } = SITE;",
      'SITE["repo"]',
    ]) {
      expect([each, read(each).unread.length]).toEqual([each, 1]);
    }
  });

  it("finds a link in any form to a path the tree does not hold, and none to one it does", () => {
    const gone = "platform/no-such-file.ts";
    expect(problems([["probe.tsx", `${forms(gone).join("\n")}\n\${SITE.designSystem}/x.md`]]))
      .toEqual([...Array(10).fill(`probe.tsx links ${gone}, which the tree does not hold`),
                "probe.tsx links WebSite/design-system/x.md, which the tree does not hold"]);
    expect(problems([["probe.tsx", forms("LICENSE").join("\n")]])).toEqual([]);
  });

  it("finds a GitHub repository named that is not the record's, written out or bare", () => {
    expect(problems([["probe.txt", "https://github.com/TinyAssets/Old and " +
                      "github.com/someone/else.git and raw.githubusercontent.com/x/y/main/z " +
                      `and ${REPOSITORY}.git and github.com/${NAMED}`]]))
      .toEqual(["probe.txt names TinyAssets/Old, not platform_repo's " + NAMED,
                "probe.txt names someone/else.git, not platform_repo's " + NAMED,
                "probe.txt names x/y, not platform_repo's " + NAMED]);
  });

  it("reads what the site publishes, the design system's source among it, and its records: " +
     "every path held, every reference read, no repository but the record's", () => {
    expect(PUBLISHED).toContain("WebSite/design-system/src");
    const files = [...treeFiles(PUBLISHED),
                   ["SITE and legal", [...NAMES.values()].join("\n")] as const];
    expect(files.some(([, text]) => read(text).paths.length > 0)).toBe(true);
    expect(problems(files)).toEqual([]);
  });
});
