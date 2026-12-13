/**
 * The site's links into this repository (`WebSite/site-react`): a link to a path on main, which
 * GitHub serves only while the tree holds it. So each names a path the checkout holds, read
 * against the tree as a link checker's offline mode reads local links. Here, not in the site's
 * own tests, which run only at its deploy, after a merge: this runs on every pull request, and
 * in the cutover's dry run on the manifest's tree.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { treeFiles } from "../kit/sources";
import { REPO } from "../paths";

// The site's own records, loaded by a computed path as the kit's `ruleLists` loads a rules file:
// the legal record (`legal-info.json`, through `lib/legal.ts`) and `SITE` (`lib/site.ts`), which
// builds every repository link of its own from the record's `platform_repo`.
const LIB = join(REPO, "WebSite", "site-react", "lib");
type Loaded = Readonly<Record<string, unknown>>;
const { legal } = await import(join(LIB, "legal.ts")) as { legal: Loaded };
const { SITE } = await import(join(LIB, "site.ts")) as { SITE: Loaded };

/** The folders the site publishes and builds its pages from, whose links are the site's. */
const PUBLISHED = ["app", "components", "lib", "public"];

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
 * `text` with each `SITE` or `legal` string it builds on, in a template (`${SITE.repo}`) or a
 * concatenation (`SITE.repo + "`), written out as its value.
 */
const resolved = (text: string): string => text
  .replace(/\$\{\s*((?:SITE|legal)(?:\.\w+)+)\s*\}/g, (all, name: string) => NAMES.get(name) ?? all)
  .replace(/\b((?:SITE|legal)(?:\.\w+)+)\s*\+\s*["'\x60]/g, (all, name: string) =>
    NAMES.get(name) ?? all);

/** A link to a path of main, written out: by any of GitHub's routes, or on its raw host. */
const LINK = new RegExp(String.raw`(?:${escape(REPOSITORY)}/[\w-]+` +
                        String.raw`|https://raw\.githubusercontent\.com/${escape(NAMED)}` +
                        String.raw`(?:/refs/heads)?)/main/([^\s"'\x60<>()#?{}$]+)`, "g");

/** A GitHub repository a text names, by its owner and name. */
const REPOSITORIES = /\b(?:github\.com|raw\.githubusercontent\.com)\/([\w.-]+\/[\w.-]+)/g;

/** Each path of main that `text` links to, written out or built on the site's records. */
const linked = (text: string): string[] =>
  [...resolved(text).matchAll(LINK)].map(([, path]) => path!.replace(/[.,;:]+$/, ""));

/** Whether the checkout holds `path`, a file or a folder, as git lists the tree. */
const holds = (path: string): boolean =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", path],
               { cwd: REPO, encoding: "utf8" }) !== "";

/**
 * How `files` (path, text) are not tied to the tree and the record: each link to a path of main
 * the tree does not hold, and each GitHub repository named that is not `platform_repo`'s.
 */
const problems = (files: Iterable<readonly [string, string]>): string[] =>
  [...files].flatMap(([file, text]) => [
    ...linked(text).filter((path) => !holds(path))
      .map((path) => `${file} links ${path}, which the tree does not hold`),
    ...[...resolved(text).matchAll(REPOSITORIES)].map(([, repository]) => repository!)
      .filter((repository) => repository.replace(/\.git$/, "") !== NAMED)
      .map((repository) => `${file} names ${repository}, not platform_repo's ${NAMED}`),
  ]);

/** A link to `path` of main in each form the site could write it, nine links. */
const forms = (path: string): string[] => [
  `${REPOSITORY}/tree/main/${path}`,
  `href={\`\${SITE.repo}/blob/main/${path}\`}`,
  `license: \`\${legal.platform_repo}/raw/main/${path}\``,
  `\${SITE.repo}/edit/main/${path} \${ SITE.repo }/commits/main/${path}`,
  `SITE.repo + "/blob/main/${path}"`,
  `legal.platform_repo + '/tree/main/${path}'`,
  `https://raw.githubusercontent.com/${NAMED}/main/${path}`,
  `https://raw.githubusercontent.com/${NAMED}/refs/heads/main/${path}`,
];

describe("the site's links into the repository", () => {
  it("reads a link to main in each form, by its path from the root", () => {
    expect(linked(`${forms("docs/x").join("\n")}\n` +
                  `a ${REPOSITORY}/tree/main/docs/y.\n` +
                  `"${REPOSITORY}/blob/main/a/b.md#c" ${REPOSITORY}/pull/1 ` +
                  `${REPOSITORY}/tree/branch/d ${REPOSITORY}/releases/download/main-x/e.apk ` +
                  "`${SITE.designSystem}/README.md` `${repo}/blob/main/${path}` " +
                  "`${SITE.nothing}/blob/main/f` https://github.com/someone/else/tree/main/g"))
      .toEqual([...Array(9).fill("docs/x"), "docs/y", "a/b.md",
                "WebSite/design-system/README.md"]);
  });

  it("finds a link in any form to a path the tree does not hold, and none to one it does", () => {
    const gone = "platform/no-such-file.ts";
    expect(problems([["probe.tsx", `${forms(gone).join("\n")}\n\${SITE.designSystem}/x.md`]]))
      .toEqual([...Array(9).fill(`probe.tsx links ${gone}, which the tree does not hold`),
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

  it("names only paths the tree holds, and no repository but the record's", () => {
    const files = [...treeFiles(PUBLISHED.map((folder) => `WebSite/site-react/${folder}`)),
                   ["SITE and legal", [...NAMES.values()].join("\n")] as const];
    expect(files.some(([, text]) => linked(text).length > 0)).toBe(true);
    expect(problems(files)).toEqual([]);
  });
});
