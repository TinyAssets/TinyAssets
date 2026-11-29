// The device runner's bundle (`runner/main.ts`), for the desktop app's utility process
// (`app/runner-host.ts`): one ES module for Electron's Node, built with the workspace's own
// esbuild (wrangler's), as the sandbox's runner is (`sandbox/build/bundle.mjs`), Electron
// left to the process that loads it. A dev run builds it from this tree; a release fetches the
// bundle by its digest from the doors (`untangle/device-install`).
//
//   node desktop/build/runner.mjs   writes desktop/out/device-runner.mjs, and says its SHA-256
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");
const require = createRequire(join(platform, "package.json"));
const esbuild = require("esbuild");

/** Where the app's host looks for the bundle (`app/main.ts`). */
export const BUNDLE = join(here, "..", "out", "device-runner.mjs");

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

/** The bundle in memory, its hook program built into it: its bytes and SHA-256. */
export async function build() {
  const built = await esbuild.build({
    entryPoints: [join(platform, "desktop/runner/main.ts")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    external: ["electron"],
    banner: { js: "import { createRequire as __ta } from 'node:module'; " +
                  "const require = __ta(import.meta.url);" },
    define: { TA_HOOK_PROGRAM: JSON.stringify(await buildHooks()) },
    legalComments: "none",
    absWorkingDir: platform,
    logLevel: "warning",
    write: false,
    outfile: BUNDLE,
  });
  const bytes = Buffer.from(built.outputFiles[0].contents);
  return { bytes, sha: createHash("sha256").update(bytes).digest("hex") };
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { bytes, sha } = await build();
  mkdirSync(dirname(BUNDLE), { recursive: true });
  writeFileSync(BUNDLE, bytes);
  console.log(`${BUNDLE} ${sha}`);
}
