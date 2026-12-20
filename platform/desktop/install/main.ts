/**
 * The protected install's installer (`install.ts`), run as root by the fresh-download
 * installer `tinyassets-install` (`device-root-install.md` §13), which fetched this file and
 * the release's Node and checked each against the digests it carries:
 *
 *   sudo sh tinyassets-install [--uid <uid>] [--no-unit]
 *
 * which runs, on a clean environment (`env.ts`),
 *
 *   installer.mjs --release <base> --version <n> --node <node folder>
 *                 --node-tarball <tarball> [--uid <uid>] [--no-unit]
 *
 * Run with a variable that entry never sets, it refuses before it does anything.
 *
 * It installs only an attested release: `release.json` at `--release`, its attestation
 * verified as the release workflow's against the Sigstore trusted root built into this file
 * (`TA_TRUSTED_ROOT`, `verify.ts`); never older than the release installed; each of its files
 * checked against the manifest; and the Node it runs on, the release's own tarball, checked
 * against the manifest too. On a Mac it installs only a release whose Mac code is of a kind it
 * accepts (`TA_SIGNING_ACCEPTED`, `release.ts` `macSigning`): a release's installer Developer
 * ID's alone, a dev build's ad hoc too (`docs/decisions/untangle-2026-11/
 * device-install-macos-signed.md`). The user it registers is the one who asked (`SUDO_UID`), or
 * `--uid` (the Mac's installer package's console user), by their account on this computer. Its engines are every npm record's, each from
 * the lock this file carries (`install.ts`).
 */
import { rmSync } from "node:fs";
import { join } from "node:path";

import { helperFingerprint, helperFingerprintFile } from "../../contract/src/device.ts";
import { npmInstalled, served } from "../../sources/src/served.ts";

import { helperIdentity, publicKeyOf } from "../helper/identity.ts";
import { askedBy, carried } from "./env.ts";
import { install } from "./install.ts";
import { fileDigest } from "./proof.ts";
import { APP_SYSTEMS, installedVersion, macSigning, stagingFolder } from "./release.ts";
import { nodeSystem } from "./runtime.ts";
import { accountOf, installSystem } from "./system.ts";
import { fetchRelease } from "./verify.ts";

/** The Sigstore trusted root this installer was built with (JSON), or null for none (`build/`). */
declare const TA_TRUSTED_ROOT: string | null;
/**
 * The kinds of a Mac's signature this installer accepts (`build-release.mjs`): Developer ID's
 * alone, unless it was built as a dev build's; null (a build from the tree), Developer ID's.
 */
declare const TA_SIGNING_ACCEPTED: readonly string[] | null;

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const fail = (why: string): never => {
  console.error(why);
  process.exit(1);
};

const handed = carried(installSystem().own);
if (handed.length > 0) {
  fail(`the installer runs only on the clean environment tinyassets-install gives it, ${
    ""}and was handed ${handed.join(", ")}: run it by that entry, with sudo`);
}
if (process.getuid?.() !== 0) {
  fail("the protected install is root's to write: run tinyassets-install with sudo");
}
const uid = Number(flag("--uid") ?? askedBy());
if (!Number.isInteger(uid) || uid <= 0) {
  fail("say whose install this is: --uid, or run it by sudo as that user");
}
const base = flag("--release");
const release = flag("--version");
const node = flag("--node");
const tarball = flag("--node-tarball");
if (base === undefined || release === undefined || !/^[1-9][0-9]*$/.test(release)
    || node === undefined || tarball === undefined) {
  fail("run the installer by tinyassets-install, which names its release and its Node");
}

const system = installSystem();
const { root, state } = system;
const user = accountOf(system, uid) ?? fail(`uid ${uid} has no account on this computer`);
// The release's files staged under the helper's own state, which root alone writes, never
// `TMPDIR`, and gone once the install is done or fails.
let staging = "";
try {
  staging = stagingFolder(state);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
try {
  if (TA_TRUSTED_ROOT === null) {
    throw new Error("this installer was built without a Sigstore trusted root " +
      "(build-release.mjs builds one in), so it installs nothing");
  }
  const staged = await fetchRelease({ base: base!, version: Number(release),
                                      trustedRoot: TA_TRUSTED_ROOT,
                                      installed: installedVersion(root), staging });
  const pinned = staged.release.node.tarballs[nodeSystem()];
  if (pinned === undefined || fileDigest(tarball!) !== pinned.sha256) {
    throw new Error(`the Node this installer runs on is not release ${
      staged.release.version}'s for ${nodeSystem()}`);
  }
  // How the release signs this Mac's code, and whether this installer accepts it.
  let signing = null;
  if (system.signed !== null) {
    const mac = nodeSystem() as (typeof APP_SYSTEMS)[number];
    if (!APP_SYSTEMS.includes(mac)) {
      throw new Error(`release ${staged.release.version} has no Mac code for ${mac}`);
    }
    const signed = macSigning(staged.release, mac);
    const accepted = TA_SIGNING_ACCEPTED ?? ["developer-id"];
    if (!accepted.includes(signed.kind)) {
      throw new Error(`release ${staged.release.version}'s code for this Mac is signed ${
        signed.kind}, and this installer accepts ${accepted.join(" or ")} alone: a dev ${
        ""}build's release is installed only by a dev build's installer`);
    }
    signing = { ...signed, files: signed.files === null ? null
      : { runtime: join(staging, signed.files.runtime),
          service: join(staging, signed.files.service) } };
  }
  await install({
    root, state, user, node: node!, signing,
    bundles: { helper: join(staging, "helper.mjs"), runner: join(staging, "helped-runner.mjs") },
    engines: [...served().values()].filter(npmInstalled),
    release: staged,
    service: !args.includes("--no-unit"),
  });
  console.log(`installed release ${staged.release.version} at ${root}, for uid ${uid}`);
} catch (error) {
  rmSync(staging, { recursive: true, force: true });
  fail(`nothing was installed: ${error instanceof Error ? error.message : String(error)}`);
}
rmSync(staging, { recursive: true, force: true });
// What the owner matches on the approval page when this computer pairs: printed here, and
// kept in a file only root writes, so no program of the user's can show another.
console.log(`this computer's protected copy has the key ${
  helperFingerprint(publicKeyOf(helperIdentity(state)))}: approve this computer in ${
  ""}TinyAssets only if it shows the same key (it is also in ${
  helperFingerprintFile(system.os)})`);
