// A release of the protected install, built (`docs/decisions/untangle-2026-11/
// device-root-install.md` §13): the release workflow's build step, which holds no secret and
// no identity token, and the root trials'. It builds the release's bundles with a Sigstore
// trusted root built into each (`TA_TRUSTED_ROOT`: the committed public-good one,
// `sigstore-trusted-root.json`), which the installer, and the helper's updates, verify the
// next release's attestation against (`verify.ts`), and writes beside them each engine's lock,
// the manifest (`release.json`) naming every file, and the fresh-download installer. It
// attests nothing: the workflow checks what it wrote (`check-release.mjs`) and attests it in a
// job of its own, which loads no build tool, so no code of esbuild's runs where the job's
// identity token can be minted.
//
//   node desktop/install/build-release.mjs --version <n> [--out <folder>]
//
// The version is the workflow's (one above the last `desktop-v` release), refused unless it is
// a whole number in digits, as the release's tag spells it. The trials alone name another
// trusted root, base and Node base (`--trusted-root`, `--base`, `--node-base`); the release
// workflow names none (`ci/guards/release-signing.test.ts`).
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync }
  from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { HELPER_STATES } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { build } from "../build/runner.mjs";
import { COMMITTED_ROOT, NOT_PUBLISHED, Unpublished } from "./check-release.mjs";
import { INSTALLER_SCRIPT, lockFiles, RELEASE_JSON, releaseBase } from "./release.ts";
import { NODE_RELEASE, nodeTarballs } from "./runtime.ts";
import { SYSTEMS } from "./system.ts";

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
 * the release with it as given), built into `out`: its bundles, `trustedRoot` (a Sigstore
 * trusted root, as JSON: the committed one unless a trial names its own) built into each; the
 * engines' locks; the manifest; and the fresh-download installer. Unattested.
 */
export async function buildRelease({ version: given, trustedRoot, out, base = undefined,
                                     nodeBase = undefined }) {
  if (typeof given !== "string" || !VERSION.test(given) || !Number.isSafeInteger(Number(given))) {
    throw new Unpublished(`a release's version is a whole number from 1, in digits alone (not ${
      JSON.stringify(given)}), ${NOT_PUBLISHED}`);
  }
  const version = Number(given);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = {};
  const put = (name, bytes) => {
    writeFileSync(join(out, name), bytes);
    files[name] = { size: bytes.length, sha256: sha256Hex(bytes) };
  };
  for (const [entry, name] of Object.entries(BUNDLED)) {
    put(name, (await build(entry, { trustedRoot })).bytes);
  }
  const locks = join(platform, "sources", "locks");
  for (const id of readdirSync(locks).sort()) {
    const named = lockFiles(id);
    put(named.manifest, readFileSync(join(locks, id, "package.json")));
    put(named.lock, readFileSync(join(locks, id, "package-lock.json")));
  }
  const tarballs = nodeTarballs(nodeBase);
  const release = { format: 1, version, files, node: { version: NODE_RELEASE.version, tarballs } };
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
      throw new Unpublished(`${mark} would be ${JSON.stringify(value)}, not a plain word, ${
        NOT_PUBLISHED}`);
    }
    script = script.replaceAll(mark, value);
  }
  if (/@[A-Z0-9_]+@/.test(script)) {
    throw new Unpublished(`tinyassets-install keeps a mark unfilled, ${NOT_PUBLISHED}`);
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
  try {
    const release = await buildRelease({
      version: flag("--version"),
      trustedRoot: readFileSync(flag("--trusted-root") ?? COMMITTED_ROOT, "utf8"),
      out: flag("--out") ?? join(here, "..", "out", "release"),
      ...flag("--base") === undefined ? {} : { base: flag("--base") },
      ...flag("--node-base") === undefined ? {} : { nodeBase: flag("--node-base") },
    });
    console.log(`release ${release.version} built, unattested`);
  } catch (error) {
    console.error(error instanceof Unpublished ? error.message
      : `the release could not be built, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
