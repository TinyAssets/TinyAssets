/**
 * The attested release (`docs/decisions/untangle-2026-11/device-root-install.md` §13): what the
 * protected install is installed from, never this app's own files. This module is what a
 * release is, and loads no dependency: the release workflow's checking step, which installs
 * nothing, and the app, which only opens the release page, read it. How a release is verified
 * and fetched is `verify.ts`'s.
 *
 * A release publishes, beside each other on its GitHub Release (`desktop-v<version>`):
 * - `release.json`, the manifest: each of the release's own files by name, with its size and
 *   SHA-256; and each system's Node tarball, its URL and SHA-256;
 * - `release.json.sigstore.json`, the release workflow's GitHub artifact attestation over
 *   `release.json` (a Sigstore bundle: keyless, so nobody holds a key);
 * - the files it names (`helper.mjs`, `helped-runner.mjs` and `installer.mjs`, which carries
 *   each engine's lock: a GitHub Release holds files by name alone, no folders);
 * - `tinyassets-install`, the fresh-download installer, which carries the digests of the Node
 *   tarballs and of `installer.mjs`; `installer.mjs` carries the Sigstore trusted root and the
 *   release workflow's identity it verifies by (`verify.ts`);
 * - the desktop app itself, one zip of it for each system it is built for (`appFile`): attested
 *   with the rest and listed in `SHA256SUMS`, but not in `release.json`, so the protected
 *   install, which fetches the files the manifest names, never downloads it
 *   (`docs/decisions/untangle-2026-11/desktop-release.md`); and, on a release whose Mac code
 *   is Developer ID's, the Mac's installer package (`INSTALL_PKG`), the same way;
 * - each Mac's code for the protected install (`macFiles`): its runtime, the app's own signed
 *   Node, and its service bundle, each named in `release.json` with the kind of its signature
 *   (`signing`) and fetched only on that Mac (`fetchedOn`); a release with any of Developer
 *   ID's names its Team ID (`team`), which the install checks each signature against
 *   (`docs/decisions/untangle-2026-11/device-install-macos-signed.md`).
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { unfitChain } from "./proof.ts";
import { SERVICE, SIGNING_KINDS, type SigningKind, TEAM_ID } from "./system.ts";

/** The manifest, its attestation, and the fresh-download installer, by their names. */
export const RELEASE_JSON = "release.json";
export const RELEASE_BUNDLE = "release.json.sigstore.json";
export const INSTALLER_SCRIPT = "tinyassets-install";

/**
 * The systems the desktop app is built for, by Node's name for each (`runtime.ts` `nodeSystem`),
 * as the installer and the app's install line pick one by `uname -m`.
 */
export const APP_SYSTEMS = Object.freeze(["darwin-arm64", "darwin-x64"] as const);

/** The desktop app's zip for `system`, as a release names it. */
export function appFile(system: (typeof APP_SYSTEMS)[number]): string {
  return `TinyAssets-${system}.zip`;
}

/**
 * The Mac's installer package (`build/sign-install.mjs`): attested and listed with the rest,
 * never in `release.json`, as the app's zips.
 */
export const INSTALL_PKG = "TinyAssets-Install.pkg";

/** A Mac's code for the protected install, by its name in a release. */
export function macFiles(system: (typeof APP_SYSTEMS)[number]):
    { readonly runtime: string; readonly service: string } {
  return { runtime: `runtime-${system}`,
           service: `${SERVICE.bundle.replace(/\.app$/, "").replaceAll(" ", "-")}-${system}.zip` };
}

/**
 * The signing job's record of how it signed a Mac's code (`build/sign-app.mjs`), beside the
 * code: its kind and Team ID, which the release's build writes into the manifest
 * (`build-release.mjs`). Never a release's own file.
 */
export function signedRecord(system: (typeof APP_SYSTEMS)[number]): string {
  return `signing-${system}.json`;
}

/** Whether the release's file `name` is fetched on `system`: another Mac's code is not. */
export function fetchedOn(name: string, system: string): boolean {
  return !APP_SYSTEMS.some((mac) => mac !== system
    && Object.values(macFiles(mac)).includes(name));
}

/** The repository that builds and attests every release. */
export const REPOSITORY = "https://github.com/TinyAssets/TinyAssets";

/** The repository's releases: a release's files, and the page the app opens to install. */
const RELEASES = `${REPOSITORY}/releases`;
export const RELEASES_PAGE = `${RELEASES}?q=desktop-v&expanded=true`;

/** A release's tag, and where its files are. */
export function releaseTag(version: number): string {
  return `desktop-v${version}`;
}
export function releaseBase(version: number): string {
  return `${RELEASES}/download/${releaseTag(version)}`;
}

/** One of the release's own files: its size and SHA-256, and a Mac code file's signature. */
export interface Asset {
  readonly size: number;
  readonly sha256: string;
  /** The kind of a Mac code file's signature (`macFiles`); absent on every other file. */
  readonly signing?: SigningKind;
}

/** The manifest, as `release.json` holds it. */
export interface Release {
  readonly format: 1;
  /** Whole, and one above the release before it. */
  readonly version: number;
  /** The release's own files, each fetched from beside `release.json` by its name. */
  readonly files: Readonly<Record<string, Asset>>;
  /** The Team ID every Developer ID signature it carries names; absent where it has none. */
  readonly team?: string;
  /** Node's release, and each system's tarball (`nodeSystem`): its URL and SHA-256. */
  readonly node: { readonly version: string;
                   readonly tarballs: Readonly<Record<string, { readonly url: string;
                                                               readonly size: number;
                                                               readonly sha256: string }>> };
}

/**
 * The most a release's manifest, and its attestation, may be: far above either (a real
 * attestation is about 11 KB), still small, so no parser reads more than this of what a
 * release's page serves before it is verified.
 */
export const RELEASE_JSON_MAX = 1024 * 1024;
export const RELEASE_BUNDLE_MAX = 64 * 1024;

const HEX64 = /^[0-9a-f]{64}$/;
/** A file's name: letters, digits, `.`, `_` and `-`, starting with neither `.` nor `-`. */
const NAME = /^\w[\w.-]*$/;

/**
 * The manifest in `json`, once its every field is of its shape. Anything else throws, saying
 * which. It checks shape alone: who made `json` is `verify.ts`'s to check, first.
 */
export function releaseOf(json: Uint8Array): Release {
  let release: Release;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(json);
    release = JSON.parse(text) as Release;
  } catch {
    throw new Error("release.json is not JSON");
  }
  const wrong = (what: string): never => {
    throw new Error(`release.json's ${what} is not of its shape`);
  };
  if (release === null || typeof release !== "object" || release.format !== 1) {
    wrong("format");
  }
  if (!Number.isSafeInteger(release.version) || release.version < 1) {
    wrong("version");
  }
  if (release.files === null || typeof release.files !== "object") {
    wrong("files");
  }
  for (const [name, asset] of Object.entries(release.files)) {
    if (!NAME.test(name) || asset === null
        || typeof asset !== "object" || !Number.isSafeInteger(asset.size) || asset.size < 0
        || typeof asset.sha256 !== "string" || !HEX64.test(asset.sha256)
        || (asset.signing !== undefined && !SIGNING_KINDS.includes(asset.signing))) {
      wrong(`file ${JSON.stringify(name)}`);
    }
  }
  const signed = Object.values(release.files).some((asset) => asset.signing === "developer-id");
  if (signed ? typeof release.team !== "string" || !TEAM_ID.test(release.team)
    : release.team !== undefined) {
    wrong("team");
  }
  const node = release.node;
  if (node === null || typeof node !== "object" || typeof node.version !== "string"
      || node.tarballs === null || typeof node.tarballs !== "object") {
    wrong("node");
  }
  for (const [system, tarball] of Object.entries(node.tarballs)) {
    if (tarball === null || typeof tarball !== "object" || typeof tarball.url !== "string"
        || !/^https:\/\//.test(tarball.url) || !Number.isSafeInteger(tarball.size)
        || tarball.size < 1 || typeof tarball.sha256 !== "string"
        || !HEX64.test(tarball.sha256)) {
      wrong(`node tarball for ${system}`);
    }
  }
  return release;
}

/** How a Mac's protected install is signed: its kind, and the Team ID of Developer ID's. */
export interface MacSigning {
  readonly kind: SigningKind;
  readonly team: string | null;
  /** The release's signed runtime and service bundle; null where it carries none (ad hoc). */
  readonly files: { readonly runtime: string; readonly service: string } | null;
}

/**
 * How `release` signs the protected install on `system` (a Mac): the kind its two code files
 * carry, or `ad-hoc` where it carries neither, the runtime then re-signed ad hoc at the
 * install (the dev path, `device-root-install.md` §14). One without the other, or the two of
 * different kinds, throws: a release never leaves its kind to be guessed.
 */
export function macSigning(release: Release, system: (typeof APP_SYSTEMS)[number]): MacSigning {
  const files = macFiles(system);
  const kinds = [files.runtime, files.service].map((name) => release.files[name]?.signing);
  if (kinds.every((kind) => kind === undefined)) {
    return { kind: "ad-hoc", team: null, files: null };
  }
  if (kinds[0] === undefined || kinds[0] !== kinds[1]) {
    throw new Error(`release ${release.version}'s code for ${system} is not one kind of ` +
                    `signature: ${files.runtime} ${kinds[0] ?? "none"}, ${files.service} ${
                      kinds[1] ?? "none"}`);
  }
  return { kind: kinds[0], team: kinds[0] === "developer-id" ? release.team! : null, files };
}

/**
 * How `release` signs the protected install on `system` (a Mac's, as `nodeSystem` names it),
 * where the installer accepts that kind (`accepted`: a release's installer Developer ID's
 * alone, a dev build's ad hoc's too); else a refusal, before anything is installed.
 */
export function acceptedSigning(release: Release, system: string,
                                accepted: readonly string[]): MacSigning {
  const mac = APP_SYSTEMS.find((one) => one === system);
  if (mac === undefined) {
    throw new Error(`release ${release.version} has no Mac code for ${system}`);
  }
  const signed = macSigning(release, mac);
  if (!accepted.includes(signed.kind)) {
    throw new Error(`release ${release.version}'s code for this Mac is signed ${signed.kind}, ` +
                    `and this installer accepts ${accepted.join(" or ")} alone: a dev build's ` +
                    "release is installed only by a dev build's installer");
  }
  return signed;
}

/** The version of the release installed at `root`, or null for none. */
export function installedVersion(root: string): number | null {
  const kept = join(root, RELEASE_JSON);
  if (!existsSync(kept)) {
    return null;
  }
  const { version } = JSON.parse(readFileSync(kept, "utf8")) as { version: unknown };
  return Number.isSafeInteger(version) ? version as number : null;
}

/**
 * A folder of root's alone, new and empty, under `parent` (the helper's state): where a
 * release's files are staged. Never `TMPDIR`, which `sudo -E` leaves the user's, who could swap
 * a file between its check and its use: so `parent` and every folder above it must be root's
 * and writable by no one else (`unfitChain`), or nothing is made.
 */
export function stagingFolder(parent: string): string {
  mkdirSync(parent, { recursive: true, mode: 0o755 });
  const unfit = unfitChain(parent);
  if (unfit !== null) {
    throw new Error(`the release is staged only where root alone writes: ${unfit}`);
  }
  const staging = mkdtempSync(join(parent, "release-"));
  chmodSync(staging, 0o700);
  return staging;
}
