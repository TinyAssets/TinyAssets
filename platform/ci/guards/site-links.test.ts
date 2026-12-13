/**
 * The site's links into this repository (`WebSite/site-react`): a link to a path on main, which
 * GitHub serves only while the tree holds it. So each names a path the checkout holds, read
 * against the tree as a link checker's offline mode reads local links. Here, not in the site's
 * own tests, which run only at its deploy, after a merge: this runs on every pull request, and
 * in the cutover's dry run on the manifest's tree.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { treeFiles } from "../kit/sources";
import { REPO } from "../paths";

/**
 * The repository, as the site reads it: `legal-info.json`'s `platform_repo`, which `lib/legal.ts`
 * hands on as it is and `lib/site.ts` builds every repository link from.
 */
const REPOSITORY = (JSON.parse(readFileSync(join(REPO, "WebSite", "site-react", "lib",
                                                 "legal-info.json"), "utf8")) as
                    { platform_repo: string }).platform_repo;
/** Its owner and name, which GitHub's raw host serves its files under. */
const NAMED = /^https:\/\/github\.com(\/[\w.-]+\/[\w.-]+)$/.exec(REPOSITORY)?.[1];
if (NAMED === undefined) {
  throw new Error(`platform_repo is not a GitHub repository's URL: ${REPOSITORY}`);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A link to a path of main: by any of GitHub's routes (`tree`, `blob`, `raw`, `edit`,
 * `commits`), from the repository spelled out, from the site's `repo` (`lib/site.ts`) in a
 * template or a concatenation, or on GitHub's raw host.
 */
const LINK = new RegExp(String.raw`(?:(?:${escape(REPOSITORY)}` +
                        String.raw`|\$\{(?:SITE\.)?repo\}|\brepo\s*\+\s*["'\x60])/[\w-]+` +
                        String.raw`|https://raw\.githubusercontent\.com${escape(NAMED)}` +
                        String.raw`(?:/refs/heads)?)/main/([^\s"'\x60<>()#?]+)`, "g");

/** Each path of main that `text` links to, from the repository root. */
const linked = (text: string): string[] =>
  [...text.matchAll(LINK)].map(([, path]) => path!.replace(/[.,;:]+$/, ""));

/** Whether the checkout holds `path`, a file or a folder, as git lists the tree. */
const holds = (path: string): boolean =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", path],
               { cwd: REPO, encoding: "utf8" }) !== "";

/** Each link `files` (path, text) make to a path of main the tree does not hold. */
const broken = (files: Iterable<readonly [string, string]>): string[] =>
  [...files].flatMap(([file, text]) => linked(text).filter((path) => !holds(path))
    .map((path) => `${file} links ${path}, which the tree does not hold`));

/** A link to `path` of main in each form the site could write it. */
const forms = (path: string): string[] => [
  `${REPOSITORY}/tree/main/${path}`,
  `href={\`\${SITE.repo}/blob/main/${path}\`}`,
  `specs: \`\${repo}/raw/main/${path}\``,
  `\${SITE.repo}/edit/main/${path} \${repo}/commits/main/${path}`,
  `SITE.repo + "/blob/main/${path}"`,
  `https://raw.githubusercontent.com${NAMED}/main/${path}`,
  `https://raw.githubusercontent.com${NAMED}/refs/heads/main/${path}`,
];

describe("the site's links into the repository", () => {
  it("reads a link to main in each form, by its path from the root", () => {
    expect(linked(`${forms("docs/x").join("\n")}\n` +
                  `a ${REPOSITORY}/tree/main/docs/y.\n` +
                  `"${REPOSITORY}/blob/main/a/b.md#c" ${REPOSITORY}/pull/1 ` +
                  `${REPOSITORY}/tree/branch/d ${REPOSITORY}/releases/download/main-x/e.apk ` +
                  "https://github.com/someone/else/tree/main/f " +
                  "https://raw.githubusercontent.com/someone/else/main/g"))
      .toEqual([...Array(8).fill("docs/x"), "docs/y", "a/b.md"]);
  });

  it("finds a link in any form to a path the tree does not hold, and none to one it does", () => {
    const gone = "platform/no-such-file.ts";
    expect(broken([["probe.tsx", forms(gone).join("\n")]]))
      .toEqual(Array(8).fill(`probe.tsx links ${gone}, which the tree does not hold`));
    expect(broken([["probe.tsx", forms("LICENSE").join("\n")]])).toEqual([]);
  });

  it("names only paths the tree holds", () => {
    const files = treeFiles(["WebSite/site-react"]);
    expect([...files.values()].some((text) => linked(text).length > 0)).toBe(true);
    expect(broken(files)).toEqual([]);
  });
});
