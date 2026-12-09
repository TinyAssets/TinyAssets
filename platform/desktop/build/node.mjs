// The Node the desktop app's runner runs its hooks and engines on
// (`docs/decisions/untangle-2026-11/device-node.md`): the release's pinned one
// (`install/runtime.ts` `NODE_RELEASE`, the protected install's own), its tarball fetched from
// nodejs.org and checked against its pinned size and SHA-256 (`pinnedNodeTarball`), and its
// `bin/node` alone unpacked where the app runs it (`app/runner-bundle.ts` `runnerAt`): a
// packaged app's `Contents/Helpers/node` (`package.mjs`), or a run from this tree's
// `out/bin/node` (`build/runner.mjs`), so the tree runs the Node a release does.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { nodeTarball, pinnedNodeTarball } from "../install/runtime.ts";

/** The pinned Node for `system` (`darwin-arm64`, as nodejs.org names it), written at `at`. */
export async function placeNode({ system, at }) {
  const tarball = nodeTarball(system);
  const bytes = await pinnedNodeTarball(system);
  const work = mkdtempSync(join(tmpdir(), "ta-node-"));
  try {
    writeFileSync(join(work, tarball), bytes);
    const node = `${tarball.replace(/\.tar\.xz$/, "")}/bin/node`;
    const unpacked = spawnSync("tar", ["-xJf", join(work, tarball), "-C", work,
                                        "--no-same-owner", node],
                               { encoding: "utf8" });
    if (unpacked.status !== 0) {
      throw new Error(`tar did not unpack ${node}: ${(unpacked.stderr ?? "").trim()
        || unpacked.error?.message || `status ${unpacked.status}`}`);
    }
    mkdirSync(dirname(at), { recursive: true });
    copyFileSync(join(work, node), at);
    chmodSync(at, 0o755);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return at;
}
