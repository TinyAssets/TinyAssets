// The Mac's installer package, `TinyAssets-Install.pkg` (`docs/decisions/untangle-2026-11/
// device-install-macos-signed.md`): the release's own fresh-download installer
// (`tinyassets-install`) as a package's `postinstall`, which macOS's Installer runs as root once
// an administrator has said yes, for the user at the Mac's console. It carries no payload and no
// trust of its own: what it installs is the attested release its installer checks, as `sudo sh
// tinyassets-install` does. Signed as `kind` says (`mac.mjs` `SIGNING`): Developer ID's by the
// founder's Developer ID Installer identity, from the same certificate's secrets as the app's,
// in a keychain made for the run and deleted after it, then notarized, its ticket stapled, and
// Gatekeeper's assessment of a package read; ad hoc's (a pull request's) unsigned. A missing
// secret, a certificate holding no Installer identity, or one of a team other than the built
// release's (`release.json` `team`), fails before anything is built, naming it (Fact 8).
//
// It loads only `node:` modules and the repository's own code, so the job that signs installs
// nothing (`ci/guards/release-signing.test.ts`).
//
//   node desktop/build/sign-install.mjs --kind developer-id --version <n> \
//     --release <dir holding tinyassets-install> --out <dir>
import {
  chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { INSTALL_PKG, INSTALLER_SCRIPT, RELEASE_JSON, releaseOf } from "../install/release.ts";
import { SIGNING } from "./mac.mjs";
import { assessedAs, notarize, ran, secretsOf, withKeychain } from "./sign-app.mjs";

/** The package's own id, which macOS's receipts name it by. */
export const INSTALL_PKG_ID = "io.tinyassets.install";

/**
 * The package's `postinstall`: the release's installer beside it, for the owner of the Mac's
 * console, which is the user who opened the package (root at the login window, whom the
 * installer refuses: an install is for a user).
 */
export const POSTINSTALL = [
  "#!/bin/sh",
  "# TinyAssets' protected install, from its installer package: the release's own",
  "# fresh-download installer, as root, for the user at the Mac's console.",
  "set -eu",
  "uid=$(/usr/bin/stat -f %u /dev/console)",
  `exec /bin/sh "$(/usr/bin/dirname "$0")/${INSTALLER_SCRIPT}" --uid "$uid"`,
  "",
].join("\n");

/** Release `version`'s installer package, from `release`'s installer, signed as `kind`. */
export function signInstall({ kind, version, release, out, env }) {
  const signing = Object.hasOwn(SIGNING, kind) ? SIGNING[kind] : undefined;
  if (signing === undefined) {
    throw new Error(`no signature is of the kind ${JSON.stringify(kind)}`);
  }
  if (typeof version !== "string" || !/^[1-9][0-9]*$/.test(version)) {
    throw new Error(`a release's version is a whole number from 1, not ${JSON.stringify(version)}`);
  }
  const secrets = signing.secrets === null ? null
    : secretsOf(kind, signing, env, "the installer package is not signed");
  // The team the built release's code is signed by, which its package's signer must be of.
  const team = secrets === null ? null
    : releaseOf(readFileSync(join(release, RELEASE_JSON))).team ?? null;
  if (secrets !== null && team === null) {
    throw new Error(`${join(release, RELEASE_JSON)} names no team (its code is not signed ` +
                    `${kind}), so the installer package is not signed`);
  }
  const work = mkdtempSync(join(tmpdir(), "ta-pkg-"));
  const pkg = join(out, INSTALL_PKG);
  try {
    const scripts = join(work, "scripts");
    mkdirSync(scripts);
    copyFileSync(join(release, INSTALLER_SCRIPT), join(scripts, INSTALLER_SCRIPT));
    writeFileSync(join(scripts, "postinstall"), POSTINSTALL);
    chmodSync(join(scripts, INSTALLER_SCRIPT), 0o755);
    chmodSync(join(scripts, "postinstall"), 0o755);
    mkdirSync(out, { recursive: true });
    rmSync(pkg, { force: true });
    /** The package built, signed by the kind's Installer identity in `keychain`, if any. */
    const build = (keychain) => {
      if (keychain !== null) {
        const found = ran(["security", "find-identity", "-v", "-p", "basic", keychain]).stdout;
        // Each "<installer>: <name> (<team>)" identity's team.
        const teams = [...found.matchAll(/"([^":]+): [^"]* \(([^()"]*)\)"/g)]
          .filter(([, what]) => what === signing.installer).map(([, , of]) => of);
        if (teams.length === 0) {
          throw new Error(`${signing.secrets.certificate} holds no ${signing.installer} ` +
                          "identity (docs/host-actions.md), so the installer package is not " +
                          "signed");
        }
        if (teams.some((of) => of !== team)) {
          throw new Error(`${signing.secrets.certificate}'s ${signing.installer} identity is ` +
                          `team ${teams.join(", ")}'s, not the release's (${team}), so the ` +
                          "installer package is not signed");
        }
      }
      ran(["pkgbuild", "--nopayload", "--scripts", scripts, "--identifier", INSTALL_PKG_ID,
           "--version", version,
           ...keychain === null ? [] : ["--sign", signing.installer, "--keychain", keychain,
                                        "--timestamp"], pkg]);
    };
    if (secrets === null) {
      build(null);
    } else {
      withKeychain(work, secrets, build, "/usr/bin/pkgbuild");
      notarize(pkg, work, secrets);
    }
    if (signing.installAssessed !== null) {
      assessedAs(pkg, "install", signing.installAssessed, kind);
    }
  } catch (error) {
    rmSync(pkg, { force: true });
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return pkg;
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  console.log(`built: ${signInstall({ kind: flag("--kind"), version: flag("--version"),
                                      release: resolve(flag("--release")),
                                      out: resolve(flag("--out")), env: process.env })}`);
}
