// A release of the protected install, built (`docs/decisions/untangle-2026-11/
// device-root-install.md` §13): the release workflow's build step, which holds no secret, and
// the root trials'. It builds the release's bundles with the committed public half of the
// release key built into the installer, and writes beside them each engine's lock, the
// manifest (`release.json`) naming every file, and the fresh-download installer. It signs
// nothing: `sign-release.mjs` signs what it wrote, in a step of its own that loads no build
// tool, so no code of esbuild's runs with the key in scope.
//
//   node desktop/install/build-release.mjs --version <n> [--next-key <SPKI PEM file>]
//     [--out <folder>]
//
// The version is taken as given and refused unless it is a whole number in digits, as the
// release's tag spells it. The trials alone name another public half, base and Node base
// (`--public-key`, `--base`, `--node-base`); the release workflow names none
// (`ci/guards/release-signing.test.ts`).
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync }
  from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { HELPER_STATES } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { build } from "../build/runner.mjs";
import { INSTALLER_SCRIPT, lockFiles, RELEASE_JSON, releaseBase, releaseKey } from "./release.ts";
import { NODE_RELEASE, nodeTarballs } from "./runtime.ts";
import { SYSTEMS } from "./system.ts";
import { COMMITTED, COMMITTED_KEY, NOT_PUBLISHED, Unsigned } from "./sign-release.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");

/** The bundles a release carries, each by its entry. */
const BUNDLED = Object.freeze({
  "desktop/helper/main.ts": "helper.mjs",
  "desktop/runner/helped.ts": "helped-runner.mjs",
  "desktop/install/main.ts": "installer.mjs",
});

/** A release's version as its tag spells it: a whole number from 1, in digits alone. */
const VERSION = /^[1-9][0-9]*$/;

/**
 * The release `version` (as given: `10`, never `010`, `1e1` or ` 10`, since the workflow tags
 * the release with it as given), built into `out`: its bundles, `publicKey` (SPKI PEM, the
 * committed one unless a trial names its own) built into the installer; the engines' locks;
 * the manifest; and the fresh-download installer. Unsigned.
 */
export async function buildRelease({ version: given, publicKey, out, nextKey = null,
                                     base = undefined, nodeBase = undefined }) {
  if (typeof given !== "string" || !VERSION.test(given) || !Number.isSafeInteger(Number(given))) {
    throw new Unsigned(`a release's version is a whole number from 1, in digits alone (not ${
      JSON.stringify(given)}), ${NOT_PUBLISHED}`);
  }
  if (publicKey === null) {
    throw new Unsigned(`${COMMITTED} is not committed yet (the founder's ask), ${NOT_PUBLISHED}`);
  }
  const version = Number(given);
  releaseKey(publicKey);
  if (nextKey !== null) {
    releaseKey(nextKey);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = {};
  const put = (name, bytes) => {
    writeFileSync(join(out, name), bytes);
    files[name] = { size: bytes.length, sha256: sha256Hex(bytes) };
  };
  for (const [entry, name] of Object.entries(BUNDLED)) {
    put(name, (await build(entry, { releaseKey: publicKey })).bytes);
  }
  const locks = join(platform, "sources", "locks");
  for (const id of readdirSync(locks).sort()) {
    const named = lockFiles(id);
    put(named.manifest, readFileSync(join(locks, id, "package.json")));
    put(named.lock, readFileSync(join(locks, id, "package-lock.json")));
  }
  const tarballs = nodeTarballs(nodeBase);
  const release = { format: 1, version, files,
                    node: { version: NODE_RELEASE.version, tarballs }, next_key: nextKey };
  writeFileSync(join(out, RELEASE_JSON), `${JSON.stringify(release, null, 1)}\n`);
  // Each system's Node tarball (`darwin-arm64` fills `@NODE_URL_DARWIN_ARM64@`), each system's
  // helper state as the contract names it (`HELPER_STATES`), and its locale (`system.ts`).
  const fill = {
    "@VERSION@": String(version), "@BASE@": base ?? releaseBase(version),
    ...Object.fromEntries(Object.entries(tarballs).flatMap(([system, tarball]) => {
      const mark = system.toUpperCase().replace("-", "_");
      return [[`@NODE_URL_${mark}@`, tarball.url], [`@NODE_SIZE_${mark}@`, String(tarball.size)],
              [`@NODE_SHA256_${mark}@`, tarball.sha256]];
    })),
    ...Object.fromEntries(Object.entries(HELPER_STATES).map(([os, state]) =>
      [`@STATE_${os.toUpperCase()}@`, state])),
    ...Object.fromEntries(Object.values(SYSTEMS).map(({ os, locale }) =>
      [`@LOCALE_${os.toUpperCase()}@`, locale])),
    "@INSTALLER_SIZE@": String(files["installer.mjs"].size),
    "@INSTALLER_SHA256@": files["installer.mjs"].sha256,
  };
  let script = readFileSync(join(here, "tinyassets-install.sh"), "utf8");
  for (const [mark, value] of Object.entries(fill)) {
    if (!/^[\w.:/@-]+$/.test(value)) {
      throw new Unsigned(`${mark} would be ${JSON.stringify(value)}, not a plain word, ${
        NOT_PUBLISHED}`);
    }
    script = script.replaceAll(mark, value);
  }
  if (/@[A-Z0-9_]+@/.test(script)) {
    throw new Unsigned(`tinyassets-install keeps a mark unfilled, ${NOT_PUBLISHED}`);
  }
  writeFileSync(join(out, INSTALLER_SCRIPT), script, { mode: 0o755 });
  return release;
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const named = flag("--public-key");
  const next = flag("--next-key");
  try {
    const release = await buildRelease({
      version: flag("--version"),
      publicKey: named !== undefined ? readFileSync(named, "utf8")
        : existsSync(COMMITTED_KEY) ? readFileSync(COMMITTED_KEY, "utf8") : null,
      out: flag("--out") ?? join(here, "..", "out", "release"),
      nextKey: next === undefined ? null : readFileSync(next, "utf8"),
      ...flag("--base") === undefined ? {} : { base: flag("--base") },
      ...flag("--node-base") === undefined ? {} : { nodeBase: flag("--node-base") },
    });
    console.log(`release ${release.version} built, unsigned`);
  } catch (error) {
    console.error(error instanceof Unsigned ? error.message
      : `the release could not be built, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
