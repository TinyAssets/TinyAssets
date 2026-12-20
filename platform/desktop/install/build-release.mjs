// A release of the protected install, built (`docs/decisions/untangle-2026-11/
// device-root-install.md` §13): the release workflow's build step, which holds no secret and
// no identity token, and the root trials'. It builds the release's bundles with a Sigstore
// trusted root built into each (`TA_TRUSTED_ROOT`: the committed public-good one,
// `sigstore-trusted-root.json`), which the installer, and the helper's updates, verify the
// next release's attestation against (`verify.ts`), and writes beside them the manifest
// (`release.json`) naming every file, and the fresh-download installer. A release carries each
// Mac's signed code, from the signing jobs' output (`--signed`, `sign-app.mjs`): its runtime and
// its service bundle, named in the manifest with their signature's kind and the Team ID, and
// the app's zip beside them; its installer accepts Developer ID's alone. Only a dev build
// (`--dev`, the trials') is made without it, or with ad hoc's, and its installer accepts ad
// hoc's too (`docs/decisions/untangle-2026-11/device-install-macos-signed.md`). It
// attests nothing: the workflow checks what it wrote (`check-release.mjs`) and attests it in a
// job of its own, which loads no build tool, so no code of esbuild's runs where the job's
// identity token can be minted.
//
//   node desktop/install/build-release.mjs --version <n> --signed <folder> [--out <folder>]
//
// The version is the workflow's (one above the last `desktop-v` release), refused unless it is
// a whole number in digits, as the release's tag spells it. The trials alone name another
// trusted root, base and Node base (`--trusted-root`, `--base`, `--node-base`), and `--dev`;
// the release workflow names none (`ci/guards/release-signing.test.ts`).
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { HELPER_STATES } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { SIGNED_RECORD } from "../build/mac.mjs";
import { build } from "../build/runner.mjs";
import { COMMITTED_ROOT, NOT_PUBLISHED, Unpublished } from "./check-release.mjs";
import {
  APP_SYSTEMS, appFile, INSTALLER_SCRIPT, macFiles, RELEASE_JSON, releaseBase,
} from "./release.ts";
import { NODE_RELEASE, nodeTarballs } from "./runtime.ts";
import { SIGNING_KINDS, SYSTEMS, TEAM_ID } from "./system.ts";

const here = dirname(fileURLToPath(import.meta.url));

/** The bundles a release carries, each by its entry. */
const BUNDLED = Object.freeze({
  "desktop/helper/main.ts": "helper.mjs",
  "desktop/runner/helped.ts": "helped-runner.mjs",
  "desktop/install/main.ts": "installer.mjs",
});

/** A release's version as its tag spells it: a whole number from 1, in digits alone. */
const VERSION = /^[1-9][0-9]*$/;

/**
 * How the signing jobs signed each Mac's code in `signed` (`sign-app.mjs`'s records): one kind
 * and one Team ID for every Mac, Developer ID's unless `dev`; else a refusal naming why.
 */
function signedKind(signed, dev) {
  const records = APP_SYSTEMS.map((system) => {
    const path = join(signed, SIGNED_RECORD(system));
    if (!existsSync(path)) {
      throw new Unpublished(`${path} is not there: the Mac's code for ${system} was not signed, ${
        NOT_PUBLISHED}`);
    }
    return JSON.parse(readFileSync(path, "utf8"));
  });
  const [{ kind, team }] = records;
  if (records.some((record) => record.kind !== kind || record.team !== team)
      || !SIGNING_KINDS.includes(kind)
      || (kind === "developer-id" ? typeof team !== "string" || !TEAM_ID.test(team)
        : team !== null)) {
    throw new Unpublished(`each Mac's code is not signed as one kind by one team (${
      JSON.stringify(records)}), ${NOT_PUBLISHED}`);
  }
  if (kind !== "developer-id" && !dev) {
    throw new Unpublished(`the Mac's code is signed ${kind}, which only a dev build carries: a ${
      ""}release's is Developer ID's, ${NOT_PUBLISHED}`);
  }
  return { kind, team };
}

/**
 * The release `version` (as given: `10`, never `010`, `1e1` or ` 10`, since the workflow tags
 * the release with it as given), built into `out`: its bundles, `trustedRoot` (a Sigstore
 * trusted root, as JSON: the committed one unless a trial names its own) built into each; the
 * manifest; and the fresh-download installer. Unattested.
 */
export async function buildRelease({ version: given, trustedRoot, out, base = undefined,
                                     nodeBase = undefined, signed = undefined, dev = false }) {
  if (typeof given !== "string" || !VERSION.test(given) || !Number.isSafeInteger(Number(given))) {
    throw new Unpublished(`a release's version is a whole number from 1, in digits alone (not ${
      JSON.stringify(given)}), ${NOT_PUBLISHED}`);
  }
  const version = Number(given);
  if (signed === undefined && !dev) {
    throw new Unpublished(`a release carries each Mac's signed code (--signed, the signing ${
      ""}jobs' output); only a dev build (--dev) is made without it, ${NOT_PUBLISHED}`);
  }
  const kind = signed === undefined ? null : signedKind(signed, dev);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = {};
  const put = (name, bytes, signing = undefined) => {
    writeFileSync(join(out, name), bytes);
    files[name] = { size: bytes.length, sha256: sha256Hex(bytes),
                    ...signing === undefined ? {} : { signing } };
  };
  const accepted = dev ? [...SIGNING_KINDS] : ["developer-id"];
  for (const [entry, name] of Object.entries(BUNDLED)) {
    put(name, (await build(entry, { trustedRoot, accepted })).bytes);
  }
  // Each Mac's signed code, named with its kind, and the app's zip beside it, unnamed.
  if (kind !== null) {
    for (const system of APP_SYSTEMS) {
      for (const name of Object.values(macFiles(system))) {
        put(name, readFileSync(join(signed, name)), kind.kind);
      }
      writeFileSync(join(out, appFile(system)), readFileSync(join(signed, appFile(system))));
    }
  }
  const tarballs = nodeTarballs(nodeBase);
  const release = { format: 1, version, files,
                    ...kind?.kind === "developer-id" ? { team: kind.team } : {},
                    node: { version: NODE_RELEASE.version, tarballs } };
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
      ...flag("--signed") === undefined ? {} : { signed: flag("--signed") },
      dev: args.includes("--dev"),
    });
    console.log(`release ${release.version} built, unattested`);
  } catch (error) {
    console.error(error instanceof Unpublished ? error.message
      : `the release could not be built, ${NOT_PUBLISHED}: ${error.message}`);
    process.exit(1);
  }
}
