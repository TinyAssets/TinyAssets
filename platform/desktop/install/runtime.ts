/**
 * The Node the protected install runs on where the installer is named none (`--runtime`): the
 * official Node release for this machine, fetched from nodejs.org and checked against the
 * digest pinned here, so a desktop with no Node of its own installs too. Its npm installs the
 * engines.
 *
 * The pin is this app's own file, so the runtime is only as sound as this app's files were
 * when it was installed, as the rest of the install is, until the signed release pins it
 * (`docs/decisions/untangle-2026-11/device-root-install.md` §13).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import { sha256Hex } from "../../contract/src/digest.ts";

import { rootEnv } from "./env.ts";
import { unfitChain } from "./proof.ts";

/** The Node release installed, and each Linux tarball's SHA-256 (its `SHASUMS256.txt`). */
export const NODE_RELEASE = Object.freeze({
  version: "v22.23.5",
  sha256: Object.freeze({
    x64: "cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8",
    arm64: "2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09",
  }) as Readonly<Record<string, string>>,
});

/** The pinned tarball's name for `arch`, or why this machine has none. */
export function nodeTarball(arch: string): string {
  if (NODE_RELEASE.sha256[arch] === undefined) {
    throw new Error(`no Node release is pinned for ${arch}: name one with --runtime`);
  }
  return `node-${NODE_RELEASE.version}-linux-${arch}.tar.xz`;
}

/** `bytes` if they are the pinned tarball for `arch`; else it says so, loudly. */
export function pinnedBytes(bytes: Uint8Array, arch: string): Uint8Array {
  const tarball = nodeTarball(arch);
  if (sha256Hex(bytes) !== NODE_RELEASE.sha256[arch]) {
    throw new Error(`${tarball} is not the Node release pinned here (its SHA-256 differs)`);
  }
  return bytes;
}

/**
 * `use` handed the pinned Node release's folder, fetched by `get` into a folder of its own
 * under `parent`, which is gone once `use` returns or throws: the unpacked release is about
 * 100 MB, and the install copies only `bin/node` from it.
 *
 * `parent` is a fixed path root owns (the helper's state), never `TMPDIR`: under `sudo -E`
 * that is the user's, who could swap the release between its check and its use. So `parent`
 * and every folder above it must be root's and writable by no one else (`unfitChain`), or
 * nothing is fetched.
 */
export async function withFetchedNode<T>(parent: string, use: (node: string) => T | Promise<T>,
                                         get: typeof fetch = fetch): Promise<T> {
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const why = unfitChain(parent, 0);
  if (why !== null) {
    throw new Error(`the Node release is fetched only where root alone writes: ${why}`);
  }
  const into = mkdtempSync(join(parent, "node-"));
  try {
    return await use(await fetchedNode(into, get));
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
}

/**
 * The pinned Node release for this machine, fetched by `get`, checked, and unpacked into
 * `into`, a root-only folder, straight from the checked bytes (no tarball is written to swap):
 * its folder (`bin/node`, `lib/node_modules/npm`).
 */
export async function fetchedNode(into: string, get: typeof fetch = fetch): Promise<string> {
  const arch = process.arch;
  const tarball = nodeTarball(arch);
  const answer = await get(`https://nodejs.org/dist/${NODE_RELEASE.version}/${tarball}`);
  if (!answer.ok) {
    throw new Error(`nodejs.org answered ${answer.status} for ${tarball}`);
  }
  const bytes = pinnedBytes(new Uint8Array(await answer.arrayBuffer()), arch);
  const done = spawnSync("tar", ["-xJf", "-", "-C", into],
                         { input: bytes, stdio: ["pipe", "inherit", "inherit"], env: rootEnv() });
  if (done.status !== 0) {
    throw new Error(`${tarball} could not be unpacked (tar and xz are needed)`);
  }
  return join(into, `node-${NODE_RELEASE.version}-linux-${arch}`);
}
