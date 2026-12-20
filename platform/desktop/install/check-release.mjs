// A release of the protected install, checked before it is attested (`docs/decisions/
// untangle-2026-11/device-root-install.md` §13): the release workflow's checking step, in the
// job that attests, and the root trials'. It checks that the manifest (`release.json`) that
// `build-release.mjs` wrote is of its shape and of the version given, that each file it
// names is there with its size and SHA-256, that each Mac's code is signed as one kind
// (`macSigning`), that the desktop app's zip for each system is there (`appFile`,
// `desktop-release.md`), and, where that code is Developer ID's, the Mac's installer package
// (`INSTALL_PKG`, `device-install-macos-signed.md`), then writes `SHA256SUMS`, which the release
// page lists. It attests and publishes nothing: the workflow attests what was checked
// (`actions/attest`), and publishes it once the attestation verifies (`verify-release.mjs`).
//
// It builds nothing and loads no dependency: only `node:` modules and the repository's own
// `release.ts`, TypeScript Node runs as it is (`ci/guards/release-signing.test.ts` holds its
// imports). So the job that can mint the workflow's identity token installs nothing, and
// nothing a dependency ships runs there.
//
//   node desktop/install/check-release.mjs --version <n> [--out <folder>]
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { sha256Hex } from "../../contract/src/digest.ts";
import {
  APP_SYSTEMS, appFile, INSTALL_PKG, INSTALLER_SCRIPT, macSigning, RELEASE_JSON, releaseOf,
  releaseTag,
} from "./release.ts";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Sigstore's public-good trusted root, verbatim from its TUF repository (its source and date:
 * `device-root-install.md`, "§13, keyless"): what a release's bundles verify the next by.
 */
export const COMMITTED_ROOT = join(here, "sigstore-trusted-root.json");
export const NOT_PUBLISHED = "so this release is not published";

/** A failure that stops the release: it is neither attested nor published. */
export class Unpublished extends Error {}

/**
 * The release `version` (as given) built in `out`, its manifest of that version, each of its
 * files the one it names, and the app's zip for each system: `SHA256SUMS` written beside them.
 */
export function checkRelease({ version, out }) {
  let release;
  try {
    release = releaseOf(readFileSync(join(out, RELEASE_JSON)));
  } catch (error) {
    throw new Unpublished(`${error.message}, ${NOT_PUBLISHED}`);
  }
  if (String(release.version) !== version) {
    throw new Unpublished(`release.json is release ${release.version}, not ${JSON.stringify(
      version)}, ${NOT_PUBLISHED}`);
  }
  for (const [name, asset] of Object.entries(release.files)) {
    const path = join(out, name);
    const bytes = existsSync(path) ? readFileSync(path) : null;
    if (bytes === null || bytes.length !== asset.size || sha256Hex(bytes) !== asset.sha256) {
      throw new Unpublished(`${name} is not the file release.json names, ${NOT_PUBLISHED}`);
    }
  }
  let kinds;
  try {
    kinds = APP_SYSTEMS.map((system) => macSigning(release, system).kind);
  } catch (error) {
    throw new Unpublished(`${error.message}, ${NOT_PUBLISHED}`);
  }
  const apps = APP_SYSTEMS.map(appFile);
  for (const name of apps) {
    if (!existsSync(join(out, name))) {
      throw new Unpublished(`${name}, the desktop app's zip, is not there, ${NOT_PUBLISHED}`);
    }
  }
  const pkg = kinds.includes("developer-id") ? [INSTALL_PKG] : [];
  for (const name of pkg) {
    if (!existsSync(join(out, name))) {
      throw new Unpublished(`${name}, the Mac's installer package, is not there, ${
        NOT_PUBLISHED}`);
    }
  }
  const sums = [INSTALLER_SCRIPT, RELEASE_JSON, ...Object.keys(release.files), ...apps, ...pkg]
    .map((name) => `${sha256Hex(readFileSync(join(out, name)))}  ${name}`);
  writeFileSync(join(out, "SHA256SUMS"), `${sums.join("\n")}\n`);
  return { release, installer: sha256Hex(readFileSync(join(out, INSTALLER_SCRIPT))) };
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  try {
    const { release, installer } = checkRelease({
      version: flag("--version"), out: flag("--out") ?? join(here, "..", "out", "release") });
    console.log(`release ${release.version} checked, to attest and publish as ${
      releaseTag(release.version)}; ${INSTALLER_SCRIPT} ${installer}`);
  } catch (error) {
    console.error(error instanceof Unpublished ? error.message
      : `the release could not be checked, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
