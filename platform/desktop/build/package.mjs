// The desktop app packaged as a Mac app, unsigned (`docs/decisions/untangle-2026-11/
// desktop-release.md`): staged (`app.mjs`), then made a `.app` by `@electron/packager` from
// the Electron the workspace pins, its zip checked against that package's own SHA-256s, its
// fuses flipped from `mac.mjs`'s table (`@electron/fuses`), its files in `app.asar` but the
// runner's bundle, which `app.asar.unpacked` holds (`app/main.ts`), the archive's digest
// embedded in Electron's framework, the release's pinned Node beside them as a helper tool
// (`Contents/Helpers/node`, `node.mjs`), which the runner runs its hooks and engines on, and
// its own binary, which refuses any argument, in place of Electron's (`app-main.mjs`). It runs
// on a Mac: only there does packager embed that digest. Beside it, the protected install's
// service bundle (`service.mjs`, `device-install-macos-signed.md`). Nothing here signs:
// `sign-app.mjs` does, in a job of its own.
//
//   node desktop/build/package.mjs --version <n> --system darwin-arm64|darwin-x64 --out <dir>
//
// writes `<dir>/TinyAssets.app` and `<dir>/<SERVICE.bundle>`, `<dir>` emptied first.
import { mkdtempSync, realpathSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
import { packager } from "@electron/packager";

import { APP_NODE, RUNNER_BUNDLE } from "../app/runner-bundle.ts";
import { APP_BUNDLE_ID } from "../install/system.ts";
import { placeAppMain } from "./app-main.mjs";
import { stageApp } from "./app.mjs";
import { FUSES, ICON, MAC_MINIMUM, PRODUCT } from "./mac.mjs";
import { placeNode } from "./node.mjs";
import { packageService } from "./service.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const require = createRequire(join(here, "..", "package.json"));

/** The fuse wire `FUSES` says, by `@electron/fuses`' index for each fuse. */
function fuseConfig() {
  return {
    version: FuseVersion.V1, strictlyRequireAllFuses: true,
    ...Object.fromEntries(Object.entries(FUSES).map(([name, on]) => {
      if (FuseV1Options[name] === undefined) {
        throw new Error(`@electron/fuses has no fuse ${name}`);
      }
      return [FuseV1Options[name], on];
    })),
  };
}

/** Release `version`'s app for `system` (`darwin-arm64`), packaged unsigned into `out`. */
export async function packageApp({ version, system, out }) {
  const [platform, arch] = system.split("-");
  if (platform !== "darwin" || !["arm64", "x64"].includes(arch)) {
    throw new Error(`the app is packaged for a Mac, darwin-arm64 or darwin-x64, not ${system}`);
  }
  const staged = mkdtempSync(join(tmpdir(), "ta-app-"));
  // Beside `out`, so the packaged app is moved there whole, on one disk.
  const built = mkdtempSync(`${out}-`);
  try {
    await stageApp({ version, out: staged });
    const [made] = await packager({
      dir: staged, out: built, platform, arch, overwrite: true, prune: false, quiet: true,
      electronVersion: require("electron/package.json").version,
      download: { checksums: require("electron/checksums.json") },
      appBundleId: APP_BUNDLE_ID,
      // The app's oldest macOS, its service bundle's too, not Electron's template's.
      extendInfo: { LSMinimumSystemVersion: MAC_MINIMUM },
      icon: join(repo, ICON),
      asar: { unpack: `**/${RUNNER_BUNDLE}` },
      // `buildPath` is the app's folder in `Electron.app/Contents/Resources/`.
      afterCopy: [async ({ buildPath }) => {
        const contents = resolve(buildPath, "..", "..");
        await flipFuses(resolve(contents, ".."), fuseConfig());
        await placeNode({ system, at: join(contents, APP_NODE) });
      }],
    });
    rmSync(out, { recursive: true, force: true });
    renameSync(made, out);
    placeAppMain({ system, app: join(out, `${PRODUCT}.app`) });
    packageService({ version, system, out });
  } finally {
    rmSync(staged, { recursive: true, force: true });
    rmSync(built, { recursive: true, force: true });
  }
  return join(out, `${PRODUCT}.app`);
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  console.log(`packaged, unsigned: ${await packageApp({
    version: flag("--version"), system: flag("--system"), out: resolve(flag("--out")) })}`);
}
