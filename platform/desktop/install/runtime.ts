/**
 * The Node the protected install runs on, a release's own (`release.ts`, §13): the official
 * Node release for each system, its tarball's SHA-256 pinned here (nodejs.org's
 * `SHASUMS256.txt`). A release's manifest names each, signed, and its fresh-download installer
 * carries them (`build-release.mjs`), so a desktop with no Node of its own installs too, and
 * checks the Node it runs on before it runs it.
 */

/** The Node release installed, and each Linux tarball's SHA-256 (its `SHASUMS256.txt`). */
export const NODE_RELEASE = Object.freeze({
  version: "v22.23.5",
  sha256: Object.freeze({
    x64: "cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8",
    arm64: "2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09",
  }) as Readonly<Record<string, string>>,
  /** Each tarball's size in bytes, which the fresh-download installer bounds its fetch by. */
  size: Object.freeze({ x64: 31_062_912, arm64: 30_222_232 }) as Readonly<Record<string, number>>,
});

/** The pinned tarball's name for `arch`, or why this machine has none. */
export function nodeTarball(arch: string): string {
  if (NODE_RELEASE.sha256[arch] === undefined) {
    throw new Error(`no Node release is pinned for ${arch}`);
  }
  return `node-${NODE_RELEASE.version}-linux-${arch}.tar.xz`;
}

/**
 * Each system's tarball as a release's manifest names it (`release.ts` `Release.node`): at
 * `base` (nodejs.org's own, unless a trial serves them), with its size and SHA-256.
 */
export function nodeTarballs(base = `https://nodejs.org/dist/${NODE_RELEASE.version}`):
    Record<string, { readonly url: string; readonly size: number; readonly sha256: string }> {
  return Object.fromEntries(Object.entries(NODE_RELEASE.sha256).map(([arch, sha256]) =>
    [arch, { url: `${base}/${nodeTarball(arch)}`, size: NODE_RELEASE.size[arch]!, sha256 }]));
}
