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
 * It installs only a signed release: `release.json` at `--release`, its signature checked
 * against the key built into this file (`TA_RELEASE_KEY`, `release.ts` `installerKey`),
 * whatever key the install holds, saying so when that key changes; never older than the
 * release installed; each of its files checked against the manifest; and the Node it runs on,
 * the release's own tarball, checked against the manifest too. The user it registers is the one
 * who asked (`SUDO_UID`), or `--uid`.
 */
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { helperFingerprint, helperFingerprintFile } from "../../contract/src/device.ts";
import { served } from "../../sources/src/served.ts";

import { helperIdentity, publicKeyOf } from "../helper/identity.ts";
import { askedBy, carried } from "./env.ts";
import { install } from "./install.ts";
import { fileDigest } from "./proof.ts";
import {
  fetchRelease, installedVersion, installerKey, keyFingerprint, lockFiles, stagingFolder,
} from "./release.ts";
import { nodeSystem } from "./runtime.ts";
import { installSystem } from "./system.ts";

/** The release key this installer was built with (SPKI PEM), or null for none (`build/`). */
declare const TA_RELEASE_KEY: string | null;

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
// The release's files staged under the helper's own state, which root alone writes, never
// `TMPDIR`, and gone once the install is done or fails.
let staging = "";
try {
  staging = stagingFolder(state);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
try {
  const { key, replacing } = installerKey(root, TA_RELEASE_KEY);
  const staged = await fetchRelease({ base: base!, version: Number(release), key,
                                      installed: installedVersion(root), staging });
  if (replacing !== null) {
    console.log(`the release key is changing: this install held the key ${
      keyFingerprint(replacing)}, and from now on holds ${keyFingerprint(staged.key)}`);
  }
  const pinned = staged.release.node.tarballs[nodeSystem()];
  if (pinned === undefined || fileDigest(tarball!) !== pinned.sha256) {
    throw new Error(`the Node this installer runs on is not release ${
      staged.release.version}'s for ${nodeSystem()}`);
  }
  // Each engine the release carries a lock for, its two files in a folder of their own, as
  // `install` takes a record's lock folder.
  const engines = [...served().values()]
    .filter((record) => record.cli?.install.manager === "npm"
      && lockFiles(record.id).lock in staged.release.files)
    .map((record) => {
      const locks = join(staging, "locks", record.id);
      mkdirSync(locks, { recursive: true, mode: 0o700 });
      copyFileSync(join(staging, lockFiles(record.id).manifest), join(locks, "package.json"));
      copyFileSync(join(staging, lockFiles(record.id).lock), join(locks, "package-lock.json"));
      return { record, locks };
    });
  install({
    root, state, uid, node: node!,
    bundles: { helper: join(staging, "helper.mjs"), runner: join(staging, "helped-runner.mjs") },
    engines,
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
