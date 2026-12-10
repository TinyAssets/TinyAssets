// The desktop app as a packaged app runs it (`docs/decisions/untangle-2026-11/
// desktop-release.md`): built from this tree into a folder of its own, which `package.mjs`
// packs into the app's archive. The app's main process imports no npm package at run time but
// the repository's own source outside `desktop/app/` (the contract, the install's release
// page, the runner's link), so a packaged app is a built one:
// - `app/main.mjs`, its main process (`app/main.ts`) as one ES module by the workspace's own
//   esbuild, Electron left to the process that loads it, JSON built in;
// - `app/preload.cjs`, `app/page/` and `app/tray/` (the tray's image), as they are, beside
//   it, where the main process finds them (`window.ts`, `lifecycle.ts`);
// - the device runner's bundle (`./runner.mjs` `build`), where the main process finds it, and
//   its SHA-256 beside it (`writeBundle`): the bundle is unpacked, outside what the archive's
//   integrity covers, so the main process checks it against the SHA-256, which the archive
//   holds, before it starts it (`app/runner-bundle.ts`);
// - `package.json`, naming the app (`mac.mjs` `PRODUCT`), its version (the release's, so the
//   app says which release it is) and its main.
// Nothing of the protected install: the release carries that apart. A run from this tree runs
// the tree itself, and never this.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RUNNER_BUNDLE } from "../app/runner-bundle.ts";
import { PRODUCT } from "./mac.mjs";
import { build, writeBundle } from "./runner.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, "..");
const platform = join(desktop, "..");
const esbuild = createRequire(join(platform, "package.json"))("esbuild");

/** The app's version as a release's tag spells it: a whole number in digits; 0 for no release. */
const VERSION = /^(?:0|[1-9][0-9]*)$/;

/**
 * The app of release `version` (`0`: built by a pull request, of no release), staged in `out`,
 * which is emptied first: every file staged, by its path from `out`, sorted (`files`), and every
 * file of this tree it is built from, by its path from `platform/`, sorted (`inputs`): what its
 * bundles read, by esbuild's own account, and what it copies.
 */
export async function stageApp({ version, out }) {
  if (typeof version !== "string" || !VERSION.test(version)) {
    throw new Error(`the app's version is a whole number in digits, not ${
      JSON.stringify(version)}`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "app"), { recursive: true });
  const main = await esbuild.build({
    entryPoints: [join(desktop, "app", "main.ts")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    external: ["electron"],
    legalComments: "none",
    absWorkingDir: platform,
    logLevel: "warning",
    outfile: join(out, "app", "main.mjs"),
    metafile: true,
  });
  cpSync(join(desktop, "app", "preload.cjs"), join(out, "app", "preload.cjs"));
  for (const folder of ["page", "tray"]) {
    cpSync(join(desktop, "app", folder), join(out, "app", folder), { recursive: true });
  }
  mkdirSync(dirname(join(out, RUNNER_BUNDLE)), { recursive: true });
  const runner = await build("desktop/runner/main.ts");
  writeBundle(join(out, RUNNER_BUNDLE), runner);
  writeFileSync(join(out, "package.json"), `${JSON.stringify({
    name: PRODUCT.toLowerCase(), productName: PRODUCT, version: `${version}.0.0`,
    main: "app/main.mjs", type: "module" }, null, 2)}\n`);
  const filesIn = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1)).sort();
  const copied = ["preload.cjs", ...["page", "tray"].flatMap((folder) =>
    filesIn(join(desktop, "app", folder)).map((file) => join(folder, file)))]
    .map((file) => join("desktop", "app", file));
  return { files: filesIn(out),
           inputs: [...new Set([...Object.keys(main.metafile.inputs), ...runner.inputs,
                                ...copied])].sort() };
}
