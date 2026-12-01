// A release of the protected install, signed (`docs/decisions/untangle-2026-11/
// device-root-install.md` §13; the founder's ask): the release workflow's signing step, and
// the root trials' with a throwaway key. It signs the exact bytes of the manifest
// (`release.json`) that `build-release.mjs` wrote, with `TA_RELEASE_SIGNING_KEY` (PKCS8 PEM),
// checks the signature against the committed public half, and writes the signature and
// `SHA256SUMS`, which the release page lists. It publishes nothing: the workflow uploads what
// was written.
//
// It builds nothing and loads no dependency: only `node:` modules and the repository's own
// signing code, TypeScript Node runs as it is (`ci/guards/release-signing.test.ts` holds its
// imports). In the release workflow it runs in a job of its own, on a fresh runner that
// installs nothing, so nothing the build ran is there with the key. It trusts the files the
// build job made for what the release holds, and checks each against the manifest's size and
// SHA-256 before it signs, so what it signs is what was built.
//
//   TA_RELEASE_SIGNING_KEY=<pem> node desktop/install/sign-release.mjs --version <n>
//     [--out <folder>]
//
// It fails, and writes no signature, when the key is absent or empty, when its public half is
// not the committed `release-signing.pub.pem`, when the manifest is of another version than
// `--version` or a file is not the one it names, or when the signature does not verify against
// it. The trials alone name another public half (`--public-key`); the release workflow names
// none.
import { createPrivateKey, createPublicKey } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { sha256Hex } from "../../contract/src/digest.ts";
import {
  INSTALLER_SCRIPT, RELEASE_JSON, RELEASE_SIG, releaseKey, releaseSignature, releaseTag, sameKey,
  verifiedRelease,
} from "./release.ts";

const here = dirname(fileURLToPath(import.meta.url));

/** The committed public half of the release key, by its path from the repository and here. */
export const COMMITTED = "platform/desktop/install/release-signing.pub.pem";
export const COMMITTED_KEY = join(here, "release-signing.pub.pem");
export const NOT_PUBLISHED = "so this release is not signed and is not published";

/** A failure, as the founder's ask says it: the release is neither signed nor published. */
export class Unsigned extends Error {}

/**
 * The release `version` built in `out`, each of its files checked against its manifest, signed
 * by `signingKey` (PKCS8 PEM), checked against `publicKey` (SPKI PEM, the committed one unless a
 * trial names its own): its signature and `SHA256SUMS` written beside it.
 */
export function signRelease({ version, signingKey, publicKey, out }) {
  if (typeof signingKey !== "string" || signingKey.trim() === "") {
    throw new Unsigned(`the release-signing key is not in the production environment, ${
      NOT_PUBLISHED}`);
  }
  if (publicKey === null) {
    throw new Unsigned(`${COMMITTED} is not committed yet (the founder's ask), ${NOT_PUBLISHED}`);
  }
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
  const json = readFileSync(join(out, RELEASE_JSON));
  const signature = `${releaseSignature(json, signingKey)}\n`;
  let release;
  try {
    release = verifiedRelease(json, signature, trusted);
  } catch {
    throw new Unsigned(`the release's signature does not verify against ${COMMITTED}, ${
      NOT_PUBLISHED}`);
  }
  if (String(release.version) !== version) {
    throw new Unsigned(`release.json is release ${release.version}, not ${JSON.stringify(
      version)}, ${NOT_PUBLISHED}`);
  }
  for (const [name, asset] of Object.entries(release.files)) {
    const path = join(out, name);
    const bytes = existsSync(path) ? readFileSync(path) : null;
    if (bytes === null || bytes.length !== asset.size || sha256Hex(bytes) !== asset.sha256) {
      throw new Unsigned(`${name} is not the file release.json names, ${NOT_PUBLISHED}`);
    }
  }
  writeFileSync(join(out, RELEASE_SIG), signature);
  const sums = [INSTALLER_SCRIPT, RELEASE_JSON, RELEASE_SIG, ...Object.keys(release.files)]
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
  const named = flag("--public-key");
  try {
    const { release, installer } = signRelease({
      version: flag("--version"),
      signingKey: process.env["TA_RELEASE_SIGNING_KEY"],
      publicKey: named !== undefined ? readFileSync(named, "utf8")
        : existsSync(COMMITTED_KEY) ? readFileSync(COMMITTED_KEY, "utf8") : null,
      out: flag("--out") ?? join(here, "..", "out", "release"),
    });
    console.log(`release ${release.version} signed, to publish as ${releaseTag(release.version)
      }; ${INSTALLER_SCRIPT} ${installer}`);
  } catch (error) {
    console.error(error instanceof Unsigned ? error.message
      : `the release could not be signed, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
