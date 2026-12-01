/**
 * The signed release (`docs/decisions/untangle-2026-11/device-root-install.md` §13): what the
 * protected install is installed from, never this app's own files.
 *
 * A release publishes, beside each other on its GitHub Release (`desktop-v<version>`):
 * - `release.json`, the manifest: each of the release's own files by name, with its size and
 *   SHA-256; each system's Node tarball, its URL and SHA-256; and, to rotate the key, the next
 *   key (`next_key`);
 * - `release.json.sig`, CI's Ed25519 signature over `release.json`'s exact bytes, in base64;
 * - the files it names (`helper.mjs`, `helped-runner.mjs`, `installer.mjs`, and each engine's
 *   lock, `lock-<id>.package.json` and `lock-<id>.package-lock.json`: a GitHub Release holds
 *   files by name alone, no folders);
 * - `tinyassets-install`, the fresh-download installer, which carries the digests of the Node
 *   tarballs and of `installer.mjs`; `installer.mjs` carries the public key.
 *
 * **Which key a release is checked by.**
 * - **A fresh download** (`tinyassets-install`, which the owner runs as root): the key built
 *   into its installer, whatever key the install holds (`installerKey`). The download is the
 *   root of trust already: run as root, it could change the install anyway. So a new key, after
 *   one is lost, reaches every computer by its owner's next fresh download. When it differs from
 *   the install's, the installer says so, with both keys' fingerprints.
 * - **The helper's own updates** (§13's next PR): the install's `keys/release.pub` alone, which
 *   only root writes, and the `next_key` a release it trusts names; never a key a download
 *   carries (`installedKey`).
 *
 * Either way, the key a release was checked by, or the `next_key` it names, is written into
 * `keys/release.pub` in the same swap as the install's files, and a release older than the one
 * installed is refused, so neither an old release nor the one that rotated the key can be
 * served again.
 */
import { createPublicKey, type KeyObject, sign, verify } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync }
  from "node:fs";
import { join } from "node:path";

import { helperFingerprint } from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";

import { unfitChain } from "./proof.ts";

/** The manifest, its signature, and the fresh-download installer, by their names. */
export const RELEASE_JSON = "release.json";
export const RELEASE_SIG = "release.json.sig";
export const INSTALLER_SCRIPT = "tinyassets-install";

/** An engine's lock files, by its id, as a release names them. */
export function lockFiles(id: string): { readonly manifest: string; readonly lock: string } {
  return { manifest: `lock-${id}.package.json`, lock: `lock-${id}.package-lock.json` };
}

/** Where an install keeps the key it trusts, and the release it was installed from. */
export const RELEASE_KEY = "keys/release.pub";

/** The repository's releases: a release's files, and the page the app opens to install. */
const RELEASES = "https://github.com/TinyAssets/TinyAssets/releases";
export const RELEASES_PAGE = `${RELEASES}?q=desktop-v&expanded=true`;

/** A release's tag, and where its files are. */
export function releaseTag(version: number): string {
  return `desktop-v${version}`;
}
export function releaseBase(version: number): string {
  return `${RELEASES}/download/${releaseTag(version)}`;
}

/** One of the release's own files: its size and SHA-256. */
export interface Asset {
  readonly size: number;
  readonly sha256: string;
}

/** The manifest, as `release.json` holds it. */
export interface Release {
  readonly format: 1;
  /** Whole, and higher than every release before it. */
  readonly version: number;
  /** The release's own files, each fetched from beside `release.json` by its name. */
  readonly files: Readonly<Record<string, Asset>>;
  /** Node's release, and each system's tarball (`process.arch`): its URL and SHA-256. */
  readonly node: { readonly version: string;
                   readonly tarballs: Readonly<Record<string, { readonly url: string;
                                                               readonly size: number;
                                                               readonly sha256: string }>> };
  /** The key the next releases are signed by (SPKI PEM), or null for the same. */
  readonly next_key: string | null;
}

const HEX64 = /^[0-9a-f]{64}$/;
/** A file's name: letters, digits, `.`, `_` and `-`, starting with neither `.` nor `-`. */
const NAME = /^\w[\w.-]*$/;

/** `pem`, an Ed25519 public key in SPKI PEM, or why not. */
export function releaseKey(pem: string): KeyObject {
  let key: KeyObject;
  try {
    key = createPublicKey(pem);
  } catch {
    throw new Error("the release key is not a public key in PEM");
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("the release key is not an Ed25519 key");
  }
  return key;
}

/** `json`'s signature by `privateKey` (PKCS8 PEM), in base64: what `release.json.sig` holds. */
export function releaseSignature(json: Uint8Array, privateKey: string): string {
  return sign(null, json, privateKey).toString("base64");
}

/** Whether `a` and `b` are one key. */
export function sameKey(a: KeyObject, b: KeyObject): boolean {
  const der = (key: KeyObject) => key.export({ type: "spki", format: "der" });
  return der(a).equals(der(b));
}

/**
 * The manifest in `json`, once `signature` verifies over its exact bytes against `key`, and
 * its every field is of its shape. Anything else throws, saying which.
 */
export function verifiedRelease(json: Uint8Array, signature: string, key: KeyObject): Release {
  const sig = Buffer.from(signature.trim(), "base64");
  if (sig.length !== 64 || !verify(null, json, key, sig)) {
    throw new Error("release.json is not signed by the release key this install trusts");
  }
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
        || typeof asset.sha256 !== "string" || !HEX64.test(asset.sha256)) {
      wrong(`file ${JSON.stringify(name)}`);
    }
  }
  const node = release.node;
  if (node === null || typeof node !== "object" || typeof node.version !== "string"
      || node.tarballs === null || typeof node.tarballs !== "object") {
    wrong("node");
  }
  for (const [arch, tarball] of Object.entries(node.tarballs)) {
    if (tarball === null || typeof tarball !== "object" || typeof tarball.url !== "string"
        || !/^https:\/\//.test(tarball.url) || !Number.isSafeInteger(tarball.size)
        || tarball.size < 1 || typeof tarball.sha256 !== "string"
        || !HEX64.test(tarball.sha256)) {
      wrong(`node tarball for ${arch}`);
    }
  }
  if (release.next_key !== null) {
    if (typeof release.next_key !== "string") {
      wrong("next_key");
    }
    releaseKey(release.next_key);
  }
  return release;
}

/** The key the install at `root` holds (`keys/release.pub`, SPKI PEM), or null for none. */
export function installedKey(root: string): string | null {
  const kept = join(root, RELEASE_KEY);
  return existsSync(kept) ? readFileSync(kept, "utf8") : null;
}

/** A release key's fingerprint, as a helper's key's is spelled (`helperFingerprint`). */
export function keyFingerprint(pem: string): string {
  return helperFingerprint(releaseKey(pem).export({ format: "jwk" }).x!)!;
}

/**
 * The key a fresh download checks a release by (`key`): the one built into its installer,
 * `built`, whatever the install at `root` holds; and the install's key when it is another one
 * (`replacing`), which the installer then says it replaces.
 */
export function installerKey(root: string, built: string | null):
    { readonly key: string; readonly replacing: string | null } {
  if (built === null) {
    throw new Error("this installer was built without the release key " +
      "(platform/desktop/install/release-signing.pub.pem), so it installs nothing");
  }
  const held = installedKey(root);
  return { key: built,
           replacing: held !== null && !sameKey(releaseKey(held), releaseKey(built)) ? held
             : null };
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
  const unfit = unfitChain(parent, 0);
  if (unfit !== null) {
    throw new Error(`the release is staged only where root alone writes: ${unfit}`);
  }
  const staging = mkdtempSync(join(parent, "release-"));
  chmodSync(staging, 0o700);
  return staging;
}

/** A release fetched and checked: its manifest's bytes and signature, and its files' folder. */
export interface Staged {
  readonly release: Release;
  readonly json: Uint8Array;
  readonly signature: string;
  /** Each of the release's own files, by its name under this folder. */
  readonly dir: string;
  /** The key the install trusts once this is installed: `next_key`, else the one it checked. */
  readonly key: string;
}

/** The most a release's manifest, and its signature, may be: far above either, still small. */
export const RELEASE_JSON_MAX = 1024 * 1024;
export const RELEASE_SIG_MAX = 1024;
/** How long any one of a release's files may take to come, whole. */
export const RELEASE_FETCH_MS = 300_000;

/** What `fetchRelease` fetches from, and into. */
export interface FetchOptions {
  /** Where the release's files are (`releaseBase`). */
  readonly base: string;
  /**
   * The release it is fetched as (its tag's number, `desktop-v<version>`), which its manifest
   * must say it is, so a signed manifest served under another tag is refused.
   */
  readonly version: number;
  /** The key the release must be signed by (`installerKey`, or the install's own). */
  readonly key: string;
  /** The version installed, which this release may not be older than; null for none. */
  readonly installed: number | null;
  /** A folder of root's alone, empty, which the release's files are written into. */
  readonly staging: string;
  readonly get?: typeof fetch;
  /** Each fetch's deadline: `RELEASE_FETCH_MS` from its start, unless a test names its own. */
  readonly deadline?: () => AbortSignal;
}

/**
 * `url`'s bytes, at most `most` of them, within `deadline`: a body past `most` is cut off
 * there, and one that has not come whole by the deadline is given up; either throws, loudly.
 */
async function fetched(get: typeof fetch, url: string, most: number,
                       deadline: AbortSignal): Promise<Uint8Array> {
  const late = new Promise<never>((_, reject) => {
    const give = () => reject(new Error(`${url} did not come whole in time`));
    if (deadline.aborted) {
      give();
    }
    deadline.addEventListener("abort", give, { once: true });
  });
  late.catch(() => undefined);
  const answer = await Promise.race([get(url, { signal: deadline }), late]);
  if (!answer.ok) {
    throw new Error(`${url} answered ${answer.status}`);
  }
  const reader = answer.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader!.read(), late]);
      if (done) {
        break;
      }
      size += value.length;
      if (size > most) {
        throw new Error(`${url} sent more than the ${most} bytes it may`);
      }
      parts.push(value);
    }
  } catch (error) {
    await reader?.cancel().catch(() => undefined);
    throw error;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

/**
 * The release at `base`, fetched as release `version`: its manifest's signature checked
 * against `key`, the release it names the one it was fetched as, never older than the one
 * installed, and each of its own files fetched into `staging` and checked against its size
 * and SHA-256. Every fetch is bounded: the manifest and its signature by small fixed sizes,
 * each file by the size the signed manifest gives it, and each by a deadline. Anything else
 * throws, and nothing is installed.
 */
export async function fetchRelease(o: FetchOptions): Promise<Staged> {
  const get = o.get ?? fetch;
  const deadline = o.deadline ?? (() => AbortSignal.timeout(RELEASE_FETCH_MS));
  const json = await fetched(get, `${o.base}/${RELEASE_JSON}`, RELEASE_JSON_MAX, deadline());
  const signature = new TextDecoder().decode(
    await fetched(get, `${o.base}/${RELEASE_SIG}`, RELEASE_SIG_MAX, deadline()));
  const release = verifiedRelease(json, signature, releaseKey(o.key));
  if (release.version !== o.version) {
    throw new Error(`release.json says release ${release.version}, but was fetched as ${
      releaseTag(o.version)}`);
  }
  if (o.installed !== null && release.version < o.installed) {
    throw new Error(`release ${release.version} is older than release ${o.installed}, ` +
      "which is installed");
  }
  for (const [name, asset] of Object.entries(release.files)) {
    const bytes = await fetched(get, `${o.base}/${name}`, asset.size, deadline());
    if (bytes.length !== asset.size || sha256Hex(bytes) !== asset.sha256) {
      throw new Error(`${name} is not the file release ${release.version} names`);
    }
    writeFileSync(join(o.staging, name), bytes, { mode: 0o600 });
  }
  return { release, json, signature, dir: o.staging, key: release.next_key ?? o.key };
}
