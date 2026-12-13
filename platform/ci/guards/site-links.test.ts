/**
 * The site's links into this repository (`WebSite/site-react`): a link to a path on main, which
 * GitHub serves only while the tree holds it. So each names a path the checkout holds, read
 * against the tree as a link checker's offline mode reads local links. Here, not in the site's
 * own tests, which run only at its deploy, after a merge: this runs on every pull request, and
 * in the cutover's dry run on the manifest's tree.
 */
import { execFileSync } from "node:child_process";

import { describe, expect, it } from "vitest";

import { treeFiles } from "../kit/sources";
import { REPO } from "../paths";

/** A link to a path of main: spelled out, or from the site's `repo` (`lib/site.ts`). */
const LINK = new RegExp(String.raw`(?:https://github\.com/TinyAssets/TinyAssets` +
                        String.raw`|\$\{(?:SITE\.)?repo\})/(?:tree|blob)/main/` +
                        String.raw`([^\s"'\x60<>()#?]+)`, "g");

/** Each path of main that `text` links to, from the repository root. */
const linked = (text: string): string[] =>
  [...text.matchAll(LINK)].map(([, path]) => path!.replace(/[.,;:]+$/, ""));

/** Whether the checkout holds `path`, a file or a folder, as git lists the tree. */
const holds = (path: string): boolean =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", path],
               { cwd: REPO, encoding: "utf8" }) !== "";

describe("the site's links into the repository", () => {
  it("reads a link to main in each spelling, by its path from the root", () => {
    expect(linked("a https://github.com/TinyAssets/TinyAssets/tree/main/docs/x.\n" +
                  "href={`${SITE.repo}/blob/main/LICENSE`} specs: `${repo}/tree/main/a/specs`, " +
                  '"https://github.com/TinyAssets/TinyAssets/blob/main/a/b.md#c" ' +
                  "https://github.com/TinyAssets/TinyAssets/pull/1 " +
                  "https://github.com/TinyAssets/TinyAssets/tree/branch/d"))
      .toEqual(["docs/x", "LICENSE", "a/specs", "a/b.md"]);
  });

  it("names only paths the tree holds", () => {
    const links = [...treeFiles(["WebSite/site-react"])].flatMap(([file, text]) =>
      linked(text).map((path) => ({ file, path })));
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter(({ path }) => !holds(path))
      .map(({ file, path }) => `${file} links ${path}, which the tree does not hold`))
      .toEqual([]);
  });
});
