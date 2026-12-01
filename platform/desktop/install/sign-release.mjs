// A release of the protected install (`docs/decisions/untangle-2026-11/device-root-install.md`
// §13), signed: CI's release step (`.github/workflows/platform-desktop-release.yml`), and the
// root trials' with a throwaway key. It builds the release's bundles with the release key built
// into the installer, writes the manifest (`release.json`) naming every file, signs its exact
// bytes with `TA_RELEASE_SIGNING_KEY` (PKCS8 PEM), checks the signature against the committed
// public half, and writes beside them the fresh-download installer and `SHA256SUMS`, which the
// release page lists. It publishes nothing: the workflow uploads what it wrote.
//
//   TA_RELEASE_SIGNING_KEY=<pem> node desktop/install/sign-release.mjs --version <n>
//     [--next-key <SPKI PEM file>] [--out <folder>]
//
// It fails, and writes no signature, when the key is absent or empty, when its public half is
// not the committed `release-signing.pub.pem`, or when the signature does not verify against
// it. The trials alone name another public half, base and Node base (`--public-key`, `--base`,
// `--node-base`); the release workflow names none (`ci/guards/release-signing.test.ts`).
import { createPrivateKey, createPublicKey } from "node:crypto";
import {
  existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { sha256Hex } from "../../contract/src/digest.ts";
import { build, RELEASE_KEY_FILE } from "../build/runner.mjs";
import {
  INSTALLER_SCRIPT, lockFiles, RELEASE_JSON, RELEASE_SIG, releaseBase, releaseKey,
  releaseSignature, releaseTag, sameKey, verifiedRelease,
} from "./release.ts";
import { NODE_RELEASE, nodeTarballs } from "./runtime.ts";

const here = dirname(fileURLToPath(import.meta.url));
const platform = join(here, "..", "..");
const COMMITTED = "platform/desktop/install/release-signing.pub.pem";
const NOT_PUBLISHED = "so this release is not signed and is not published";

/** The bundles a release carries, each by its entry. */
const BUNDLED = Object.freeze({
  "desktop/helper/main.ts": "helper.mjs",
  "desktop/runner/helped.ts": "helped-runner.mjs",
  "desktop/install/main.ts": "installer.mjs",
});

/** A failure, as the founder's ask says it: the release is neither signed nor published. */
class Unsigned extends Error {}

/** A release's version as its tag spells it: a whole number from 1, in digits alone. */
const VERSION = /^[1-9][0-9]*$/;

/**
 * The release `version` (as given: `10`, never `010`, `1e1` or ` 10`, since the workflow tags
 * the release with it as given), signed by `signingKey` (PKCS8 PEM), written into `out`: its
 * manifest,
 * signature, bundles, engines' locks, fresh-download installer and `SHA256SUMS`. Checked
 * against `publicKey` (SPKI PEM, the committed one unless a trial names its own).
 */
export async function signRelease({ version: given, signingKey, publicKey, out, nextKey = null,
                                    base = undefined, nodeBase = undefined }) {
  if (typeof signingKey !== "string" || signingKey.trim() === "") {
    throw new Unsigned(`the release-signing key is not in the production environment, ${
      NOT_PUBLISHED}`);
  }
  if (publicKey === null) {
    throw new Unsigned(`${COMMITTED} is not committed yet (the founder's ask), ${NOT_PUBLISHED}`);
  }
  if (typeof given !== "string" || !VERSION.test(given) || !Number.isSafeInteger(Number(given))) {
    throw new Unsigned(`a release's version is a whole number from 1, in digits alone (not ${
      JSON.stringify(given)}), ${NOT_PUBLISHED}`);
  }
  const version = Number(given);
  const trusted = releaseKey(publicKey);
  let ours;
  try {
    ours = createPublicKey(createPrivateKey(signingKey));
  } catch {
    throw new Unsigned(`TA_RELEASE_SIGNING_KEY is not a private key in PEM, ${NOT_PUBLISHED}`);
  }
  if (!sameKey(ours, trusted)) {
    throw new Unsigned(`the release-signing key's public half differs from ${COMMITTED}, ${
      NOT_PUBLISHED}`);
  }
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
  const json = new TextEncoder().encode(`${JSON.stringify(release, null, 1)}\n`);
  const signature = `${releaseSignature(json, signingKey)}\n`;
  try {
    verifiedRelease(json, signature, trusted);
  } catch {
    throw new Unsigned(`the release's signature does not verify against ${COMMITTED}, ${
      NOT_PUBLISHED}`);
  }
  writeFileSync(join(out, RELEASE_JSON), json);
  writeFileSync(join(out, RELEASE_SIG), signature);
  const fill = {
    "@VERSION@": String(version), "@BASE@": base ?? releaseBase(version),
    "@NODE_URL_X64@": tarballs.x64.url, "@NODE_SHA256_X64@": tarballs.x64.sha256,
    "@NODE_URL_ARM64@": tarballs.arm64.url, "@NODE_SHA256_ARM64@": tarballs.arm64.sha256,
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
  const sums = [INSTALLER_SCRIPT, RELEASE_JSON, RELEASE_SIG, ...Object.keys(files)]
    .map((name) => `${sha256Hex(readFileSync(join(out, name)))}  ${name}`);
  writeFileSync(join(out, "SHA256SUMS"), `${sums.join("\n")}\n`);
  return { release, installer: sha256Hex(script) };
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
    const { release, installer } = await signRelease({
      version: flag("--version"),
      signingKey: process.env["TA_RELEASE_SIGNING_KEY"],
      publicKey: named !== undefined ? readFileSync(named, "utf8")
        : existsSync(RELEASE_KEY_FILE) ? readFileSync(RELEASE_KEY_FILE, "utf8") : null,
      out: flag("--out") ?? join(here, "..", "out", "release"),
      nextKey: next === undefined ? null : readFileSync(next, "utf8"),
      ...flag("--base") === undefined ? {} : { base: flag("--base") },
      ...flag("--node-base") === undefined ? {} : { nodeBase: flag("--node-base") },
    });
    console.log(`release ${release.version} signed, to publish as ${releaseTag(release.version)
      }; ${INSTALLER_SCRIPT} ${installer}`);
  } catch (error) {
    console.error(error instanceof Unsigned ? error.message
      : `the release could not be built, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
