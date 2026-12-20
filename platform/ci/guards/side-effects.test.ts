/**
 * A workspace's `package.json` `sideEffects` tells every bundler (esbuild, wrangler's) which of
 * its modules may be left out when nothing reads them. The contract's and the sources' name
 * every file of theirs but `src/` as having effects (their tests, their guards, a CLI, a fake
 * server), so the claim is `src/`'s alone, and the image's install takes in only what it reads
 * of them (`docs/decisions/untangle-2026-11/image-limits-link.md`). That `src/` does nothing
 * on import is the module-state rule's (`ci/kit/module-state.ts`, held over every `src/` by
 * `module-state.test.ts`): no statement that runs at load, no exemption for these two.
 *
 * The flag's reach is read from esbuild itself: each script of a flagged workspace imported
 * for its effects alone, and esbuild names each import it leaves out for the flag.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { extname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { ruleLists } from "../kit/owed";
import { KINDS, treeFiles } from "../kit/sources";
import { PLATFORM } from "../paths";

const esbuild = createRequire(join(PLATFORM, "package.json"))("esbuild") as
  typeof import("esbuild");

/** Each workspace whose `package.json` says which of its modules have side effects. */
function flagged(): string[] {
  const { workspaces } = JSON.parse(readFileSync(join(PLATFORM, "package.json"), "utf8")) as
    { workspaces: string[] };
  return workspaces.filter((workspace) => (JSON.parse(readFileSync(
    join(PLATFORM, workspace, "package.json"), "utf8")) as { sideEffects?: unknown })
    .sideEffects !== undefined);
}

/**
 * Of `scripts` (paths from `platform/`), those esbuild marks free of side effects: each
 * imported for its effects alone in one build, as a module that has one, so the flag alone
 * decides (a module of types alone would be left out unnamed).
 */
async function markedFree(scripts: readonly string[]): Promise<string[]> {
  const entry = scripts.map((path) => `import ${JSON.stringify(`./${path}`)};`).join("\n");
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: PLATFORM, sourcefile: "entry.mjs" },
    bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
    absWorkingDir: PLATFORM,
    plugins: [{
      name: "an-effect-each",
      setup(build) {
        build.onLoad({ filter: /.*/ }, () => ({ contents: "console.log(0);", loader: "js" }));
      },
    }],
  });
  return result.warnings.flatMap((warning) => {
    const path = /^Ignoring this import because "([^"]+)" was marked/.exec(warning.text)?.[1];
    return path === undefined ? [] : [path];
  }).sort();
}

describe("a workspace's side-effects flag", () => {
  it("marks free its src/ alone, which the module-state rule holds with no exemption",
     async () => {
    const workspaces = flagged();
    expect(workspaces).toEqual(expect.arrayContaining(["contract", "sources"]));
    const exempt = await ruleLists<unknown>("MODULE_STATE");
    expect(workspaces.filter((workspace) => exempt.has(workspace))).toEqual([]);
    const scripts = [...treeFiles(["platform"]).keys()]
      .map((path) => path.slice("platform/".length))
      .filter((path) => workspaces.some((workspace) => path.startsWith(`${workspace}/`))
                        && extname(path) in KINDS);
    expect(await markedFree(scripts))
      .toEqual(scripts.filter((path) => /^[^/]+\/src\//.test(path)).sort());
  });
});
