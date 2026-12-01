// The device's bundles, each one ES module built with the workspace's own esbuild (wrangler's),
// as the sandbox's runner is (`sandbox/build/bundle.mjs`):
// - `device-runner.mjs` (`runner/main.ts`), the app's own runner in its utility process
//   (`app/runner-host.ts`), Electron left to the process that loads it;
// - `helped-runner.mjs` (`runner/helped.ts`), the runner the protected install's helper starts;
// - `helper.mjs` (`helper/main.ts`), the helper itself, and `installer.mjs`
//   (`install/main.ts`), which installs them from a signed release (`device-root-install.md`
//   §13), the release key built into it (`TA_RELEASE_KEY`: `install/release-signing.pub.pem`,
//   or none while that is not committed, when the installer installs nothing).
// A dev run builds them from this tree; a release (`install/sign-release.mjs`) builds them
// again, with its key, into its signed files.
//
//   node desktop/build/runner.mjs   writes each into desktop/out/, and says its SHA-256
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");
const require = createRequire(join(platform, "package.json"));
const esbuild = require("esbuild");

/** Where the app's host looks for the bundle (`app/main.ts`). */
export const BUNDLE = join(here, "..", "out", "device-runner.mjs");

/** Each bundle by its entry: its file in `out/`. */
export const BUNDLES = Object.freeze({
  "desktop/runner/main.ts": "device-runner.mjs",
  "desktop/runner/helped.ts": "helped-runner.mjs",
  "desktop/helper/main.ts": "helper.mjs",
  "desktop/install/main.ts": "installer.mjs",
});

/**
 * The hook program (`runner/hook-entry.ts`), CommonJS, which Node starts without its ES module
 * loader at each decided call and hook event: its text, which the runner carries.
 */
export async function buildHooks() {
  const built = await esbuild.build({
    entryPoints: [join(platform, "desktop/runner/hook-entry.ts")], bundle: true,
    platform: "node", target: "node22", format: "cjs", legalComments: "none",
    absWorkingDir: platform, logLevel: "warning", write: false, outfile: "hooks.cjs",
  });
  return Buffer.from(built.outputFiles[0].contents).toString("utf8");
}

/** The committed release key (SPKI PEM), the one releases are signed by, or null for none. */
export const RELEASE_KEY_FILE = join(here, "..", "install", "release-signing.pub.pem");
export function committedReleaseKey() {
  return existsSync(RELEASE_KEY_FILE) ? readFileSync(RELEASE_KEY_FILE, "utf8") : null;
}

/**
 * A bundle in memory (`entry`'s), its hook program and the release key (`releaseKey`, SPKI PEM;
 * the committed one unless named) built into it: its bytes and SHA-256.
 */
export async function build(entry = "desktop/runner/main.ts",
                            { releaseKey = committedReleaseKey() } = {}) {
  const built = await esbuild.build({
    entryPoints: [join(platform, entry)],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    external: ["electron"],
    banner: { js: "import { createRequire as __ta } from 'node:module'; " +
                  "const require = __ta(import.meta.url);" },
    define: { TA_HOOK_PROGRAM: JSON.stringify(await buildHooks()),
              TA_RELEASE_KEY: JSON.stringify(releaseKey) },
    legalComments: "none",
    absWorkingDir: platform,
    logLevel: "warning",
    write: false,
    outfile: join(dirname(BUNDLE), BUNDLES[entry]),
  });
  const bytes = Buffer.from(built.outputFiles[0].contents);
  return { bytes, sha: createHash("sha256").update(bytes).digest("hex") };
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  mkdirSync(dirname(BUNDLE), { recursive: true });
  for (const [entry, file] of Object.entries(BUNDLES)) {
    const { bytes, sha } = await build(entry);
    const out = join(dirname(BUNDLE), file);
    writeFileSync(out, bytes);
    console.log(`${out} ${sha}`);
  }
}
