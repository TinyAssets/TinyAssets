/**
 * The Node the protected install runs on, a release's own (`release.ts`, §13): the official
 * Node release for each system, its tarball's SHA-256 pinned here (nodejs.org's
 * `SHASUMS256.txt`). A release's manifest names each, signed, and its fresh-download installer
 * carries them (`build-release.mjs`), so a desktop with no Node of its own installs too, and
 * checks the Node it runs on before it runs it. The desktop app carries the same Node
 * (`build/node.mjs`, `docs/decisions/untangle-2026-11/device-node.md`), so a device runs one
 * Node whether or not the protected install is there.
 */
import { sha256Hex } from "../../contract/src/digest.ts";

/**
 * The Node release installed, and each tarball's SHA-256 (its `SHASUMS256.txt`), by Node's own
 * name for its system and machine (`nodeSystem`).
 */
export const NODE_RELEASE = Object.freeze({
  version: "v22.23.5",
  sha256: Object.freeze({
    "linux-x64": "cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8",
    "linux-arm64": "2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09",
    "darwin-x64": "d68bf234a07781141dfca61ae4461c24560f70bd53223d76a41529eb02e8554e",
    "darwin-arm64": "d0c68c321161bb2c6483efea9a343010dea8e5e7f60d73c6a7eba140016d662f",
  }) as Readonly<Record<string, string>>,
  /** Each tarball's size in bytes, which the fresh-download installer bounds its fetch by. */
  size: Object.freeze({ "linux-x64": 31_062_912, "linux-arm64": 30_222_232,
                        "darwin-x64": 27_448_564, "darwin-arm64": 25_919_840 }) as
    Readonly<Record<string, number>>,
});

/** This machine's name for its Node tarball, as nodejs.org names it (`darwin-arm64`). */
export function nodeSystem(platform: string = process.platform, arch: string = process.arch):
    string {
  return `${platform}-${arch}`;
}

/** The pinned tarball's name for `system` (`nodeSystem`), or why this machine has none. */
export function nodeTarball(system: string): string {
  if (NODE_RELEASE.sha256[system] === undefined) {
    throw new Error(`no Node release is pinned for ${system}`);
  }
  return `node-${NODE_RELEASE.version}-${system}.tar.xz`;
}

/**
 * The pinned tarball for `system` (`nodeSystem`), fetched from nodejs.org and checked against
 * its pinned size and SHA-256, or the refusal of one that is not: the bytes a build or a trial
 * unpacks Node from.
 */
export async function pinnedNodeTarball(system: string = nodeSystem()): Promise<Uint8Array> {
  const pinned = nodeTarballs()[system];
  if (pinned === undefined) {
    throw new Error(`no Node release is pinned for ${system}`);
  }
  const answer = await fetch(pinned.url);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (!answer.ok || bytes.length !== pinned.size || sha256Hex(bytes) !== pinned.sha256) {
    throw new Error(`${pinned.url} is not the pinned ${nodeTarball(system)}: HTTP ${
      answer.status}, ${bytes.length} bytes`);
  }
  return bytes;
}

/**
 * Each system's tarball as a release's manifest names it (`release.ts` `Release.node`): at
 * `base` (nodejs.org's own, unless a trial serves them), with its size and SHA-256.
 */
export function nodeTarballs(base = `https://nodejs.org/dist/${NODE_RELEASE.version}`):
    Record<string, { readonly url: string; readonly size: number; readonly sha256: string }> {
  return Object.fromEntries(Object.entries(NODE_RELEASE.sha256).map(([system, sha256]) =>
    [system, { url: `${base}/${nodeTarball(system)}`, size: NODE_RELEASE.size[system]!,
               sha256 }]));
}
