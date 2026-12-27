// The device's bundles, each one ES module built with the workspace's own esbuild (wrangler's),
// as the sandbox's runner is (`sandbox/build/bundle.mjs`):
// - `device-runner.mjs` (`runner/main.ts`), the app's own runner in its utility process
//   (`app/runner-host.ts`), Electron left to the process that loads it;
// - `helped-runner.mjs` (`runner/helped.ts`), the runner the protected install's helper starts;
// - `helper.mjs` (`helper/main.ts`), the helper itself, and `installer.mjs`
//   (`install/main.ts`), which installs them from an attested release
//   (`device-root-install.md` §13), the Sigstore trusted root its builder names built into
//   each (`TA_TRUSTED_ROOT`), which verifies the next release's attestation, and the kinds of
//   a Mac's signature its installer accepts (`TA_SIGNING_ACCEPTED`, `install/main.ts`).
// A dev run builds them from this tree, its installer with no trusted root, so it installs
// nothing; a release (`install/build-release.mjs`) builds them again with the committed one,
// into the files the release workflow then attests.
//
// A run from this tree runs its hooks and engines on the release's pinned Node too, which the
// same command puts in `out/` (`node.mjs`, `app/runner-bundle.ts` `TREE_NODE`), fetched again
// only when the one there is not the pinned version, as after a new pin.
//
//   node desktop/build/runner.mjs   writes each into desktop/out/, its SHA-256 beside it
//                                   (`writeBundle`), and the pinned Node, and says them
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as esbuild from "esbuild";

import { digestOf, RUNNER_BUNDLE, TREE_NODE } from "../app/runner-bundle.ts";
import { NODE_RELEASE, nodeSystem } from "../install/runtime.ts";
import { placeNode } from "./node.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");

/** Where the app's host looks for the bundle in a run from this tree (`app/main.ts`). */
export const BUNDLE = join(here, "..", RUNNER_BUNDLE);

/** Each bundle by its entry: its file in `out/`. */
export const BUNDLES = Object.freeze({
  "desktop/runner/main.ts": basename(BUNDLE),
  "desktop/runner/helped.ts": "helped-runner.mjs",
  "desktop/helper/main.ts": "helper.mjs",
  "desktop/install/main.ts": "installer.mjs",
});

/**
 * The hook program (`runner/hook-entry.ts`), CommonJS, which Node starts without its ES module
 * loader at each decided call and hook event: its text, which the runner carries, and the
 * files it is built from, by their paths from `platform/`.
 */
async function hooks() {
  const built = await esbuild.build({
    entryPoints: [join(platform, "desktop/runner/hook-entry.ts")], bundle: true,
    platform: "node", target: "node22", format: "cjs", legalComments: "none",
    absWorkingDir: platform, logLevel: "warning", write: false, outfile: "hooks.cjs",
    metafile: true,
  });
  return { text: Buffer.from(built.outputFiles[0].contents).toString("utf8"),
           inputs: Object.keys(built.metafile.inputs) };
}

/** The hook program's text (`hooks`). */
export async function buildHooks() {
  return (await hooks()).text;
}

/**
 * A bundle in memory (`entry`'s), its hook program, a Sigstore trusted root (`trustedRoot`,
 * as JSON; none unless named) and the kinds of a Mac's signature an installer accepts
 * (`accepted`; none named, Developer ID's alone) built into it: its bytes, its SHA-256 and the
 * files it is built from, by their paths from `platform/`, sorted.
 */
export async function build(entry = "desktop/runner/main.ts",
                            { trustedRoot = null, accepted = null } = {}) {
  const hook = await hooks();
  const built = await esbuild.build({
    entryPoints: [join(platform, entry)],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    external: ["electron"],
    banner: { js: "import { createRequire as __ta } from 'node:module'; " +
                  "const require = __ta(import.meta.url);" },
    define: { TA_HOOK_PROGRAM: JSON.stringify(hook.text),
              TA_TRUSTED_ROOT: JSON.stringify(trustedRoot),
              TA_SIGNING_ACCEPTED: JSON.stringify(accepted) },
    legalComments: "none",
    absWorkingDir: platform,
    logLevel: "warning",
    write: false,
    metafile: true,
    outfile: join(dirname(BUNDLE), BUNDLES[entry]),
  });
  const bytes = Buffer.from(built.outputFiles[0].contents);
  return { bytes, sha: createHash("sha256").update(bytes).digest("hex"),
           inputs: [...new Set([...Object.keys(built.metafile.inputs), ...hook.inputs])].sort() };
}

/**
 * A built bundle written at `path`, and its SHA-256 (hex, then a newline) beside it
 * (`digestOf`), against which the app checks its runner's bundle before it starts it
 * (`app/runner-bundle.ts`).
 */
export function writeBundle(path, { bytes, sha }) {
  writeFileSync(path, bytes);
  writeFileSync(digestOf(path), `${sha}\n`);
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  mkdirSync(dirname(BUNDLE), { recursive: true });
  for (const [entry, file] of Object.entries(BUNDLES)) {
    const built = await build(entry);
    const out = join(dirname(BUNDLE), file);
    writeBundle(out, built);
    console.log(`${out} ${built.sha}`);
  }
  const node = join(here, "..", TREE_NODE);
  const placed = spawnSync(node, ["--version"], { encoding: "utf8" }).stdout?.trim();
  console.log(placed === NODE_RELEASE.version
    ? `${node} ${placed}, already there`
    : await placeNode({ system: nodeSystem(), at: node }));
}
