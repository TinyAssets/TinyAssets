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
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sha256Hex } from "../../contract/src/digest.ts";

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
 * `use` handed the pinned Node release's folder, fetched by `get` into a root-only folder of
 * its own (`fetchedNode`), which is gone once `use` returns or throws: the tarball and the
 * unpacked release are about 100 MB, and the install copies only `bin/node` from them.
 */
export async function withFetchedNode<T>(use: (node: string) => T | Promise<T>,
                                         get: typeof fetch = fetch): Promise<T> {
  const into = mkdtempSync(join(tmpdir(), "tinyassets-node-"));
  try {
    return await use(await fetchedNode(into, get));
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
}

/**
 * The pinned Node release for this machine, fetched by `get`, checked and unpacked into
 * `into`, a root-only folder: its folder (`bin/node`, `lib/node_modules/npm`).
 */
export async function fetchedNode(into: string, get: typeof fetch = fetch): Promise<string> {
  const arch = process.arch;
  const tarball = nodeTarball(arch);
  const answer = await get(`https://nodejs.org/dist/${NODE_RELEASE.version}/${tarball}`);
  if (!answer.ok) {
    throw new Error(`nodejs.org answered ${answer.status} for ${tarball}`);
  }
  const bytes = pinnedBytes(new Uint8Array(await answer.arrayBuffer()), arch);
  writeFileSync(join(into, tarball), bytes, { mode: 0o600 });
  const done = spawnSync("tar", ["-xJf", join(into, tarball), "-C", into], { stdio: "inherit" });
  if (done.status !== 0) {
    throw new Error(`${tarball} could not be unpacked (tar and xz are needed)`);
  }
  return join(into, `node-${NODE_RELEASE.version}-linux-${arch}`);
}
