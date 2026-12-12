/**
 * Every module the desktop's own scripts load runs in Node as it is (type stripping): the
 * build, the packaged app's checks and the release's tools are `.mjs` files Node runs with no
 * bundler, so each `.ts` module they import, and each that one imports, must resolve as
 * written. A sibling imported without its `.ts` is found by a bundler and by vitest, never by
 * Node: the Mac app job's `packaged.mjs` met `core/layout.ts`'s `./fsafe` so
 * (`docs/decisions/untangle-2026-11/engine-install-one.md`).
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { PLATFORM } from "../../ci/paths";

const DESKTOP = join(PLATFORM, "desktop");

/** Every `.mjs` script of the desktop's own, never a build's output. */
function scripts(dir = DESKTOP): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["out", "node_modules", "dist"].includes(entry.name) ? [] : scripts(path);
    }
    return entry.name.endsWith(".mjs") ? [path] : [];
  });
}

describe("the desktop's scripts in Node", () => {
  it("load every `.ts` module they import under Node's type stripping, as Node runs them", () => {
    const modules = [...new Set(scripts().flatMap((script) =>
      [...readFileSync(script, "utf8").matchAll(/from "(\.{1,2}\/[^"]+\.ts)"/g)]
        .map((found) => pathToFileURL(resolve(dirname(script), found[1]!)).href)))].sort();
    expect(modules.length).toBeGreaterThan(0);
    // Each module on its own, so every one that fails is named, not only the first.
    const load = `const failed = [];
      for (const url of ${JSON.stringify(modules)}) {
        await import(url).catch((error) =>
          failed.push(url.slice(url.indexOf("/platform/") + 10) + ": "
            + error.message.split("\\n")[0]));
      }
      console.log(JSON.stringify(failed));`;
    const ran = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings",
                                             "--input-type=module", "-e", load],
                          { cwd: PLATFORM, encoding: "utf8" });
    expect([ran.status, ran.stderr]).toEqual([0, ""]);
    expect(JSON.parse(ran.stdout)).toEqual([]);
  });
});
