// A release of the protected install, its attestation verified before it is published
// (`docs/decisions/untangle-2026-11/device-root-install.md` §13): the release workflow's
// verifying job, after the job that attests, and the root trials'. It verifies the attestation
// (`release.json.sigstore.json`) over the manifest that `check-release.mjs` checked, against
// the committed Sigstore trusted root, by the same policy a device's installer verifies by
// (`verify.ts`), and the manifest's version against the one given. So an attestation a device
// would refuse (a certificate whose identity differs from the policy, say) fails the release,
// and is never published.
//
//   node desktop/install/verify-release.mjs --version <n> [--out <folder>]
//
// The trials alone name another trusted root (`--trusted-root`); the release workflow names
// none (`ci/guards/release-signing.test.ts`).
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { COMMITTED_ROOT, NOT_PUBLISHED, Unpublished } from "./check-release.mjs";
import { RELEASE_BUNDLE, RELEASE_JSON, releaseTag } from "./release.ts";
import { verifiedRelease } from "./verify.ts";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * The release `version` (as given) in `out`, its attestation verified against `trustedRoot` (a
 * Sigstore trusted root, as JSON) as a device verifies it.
 */
export function verifyRelease({ version, out, trustedRoot }) {
  let release;
  try {
    release = verifiedRelease(readFileSync(join(out, RELEASE_JSON)),
                              readFileSync(join(out, RELEASE_BUNDLE)), trustedRoot);
  } catch (error) {
    throw new Unpublished(`${error.message}, ${NOT_PUBLISHED}`);
  }
  if (String(release.version) !== version) {
    throw new Unpublished(`release.json is release ${release.version}, not ${JSON.stringify(
      version)}, ${NOT_PUBLISHED}`);
  }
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
    const release = verifyRelease({
      version: flag("--version"), out: flag("--out") ?? join(here, "..", "out", "release"),
      trustedRoot: readFileSync(flag("--trusted-root") ?? COMMITTED_ROOT, "utf8") });
    console.log(`release ${release.version}'s attestation verifies, to publish as ${
      releaseTag(release.version)}`);
  } catch (error) {
    console.error(error instanceof Unpublished ? error.message
      : `the release could not be verified, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
