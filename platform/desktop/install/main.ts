/**
 * The protected install's entry (`install.ts`), run as root by the system's own prompt: from
 * the app, `pkexec` (polkit's dialog); by hand, `sudo`. Linux's, in this slice; macOS's is its
 * `.pkg` (`device-root-install.md` §3).
 *
 *   node out/installer.mjs [--uid <uid>] [--runtime <node>] [--no-unit]
 *
 * The user it registers is the one who asked: `PKEXEC_UID` or `SUDO_UID`, or `--uid`. The
 * bundles are this build's own (`out/`), the engines' locks this tree's (`sources/locks/`).
 * The runtime is `--runtime`'s, or the Node release pinned in `runtime.ts`, fetched and checked,
 * so a desktop with no Node of its own installs too. All of it is this app's own files, so the
 * install is only as sound as they were when it ran, until the signed release
 * (`device-root-install.md` §13).
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { served } from "../../sources/src/served.ts";

import { HELPER_STATE } from "../helper/paths.ts";
import { install } from "./install.ts";
import { INSTALL_ROOT } from "./proof.ts";
import { withFetchedNode } from "./runtime.ts";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

if (process.getuid?.() !== 0) {
  console.error("the protected install is root's to write: run it by pkexec or sudo");
  process.exit(1);
}
// sudo's own `SUDO_UID` first: under `sudo -E` a `PKEXEC_UID` could be the caller's.
const uid = Number(flag("--uid") ?? process.env["SUDO_UID"] ?? process.env["PKEXEC_UID"]);
if (!Number.isInteger(uid) || uid <= 0) {
  console.error("say whose install this is: --uid, or run it by pkexec or sudo as that user");
  process.exit(1);
}
const out = dirname(fileURLToPath(import.meta.url));
const named = flag("--runtime");
if (named !== undefined && !existsSync(named)) {
  console.error(`no Node at ${named} to install as the runtime`);
  process.exit(1);
}
const locks = join(out, "..", "..", "sources", "locks");

/** The install, its runtime `runtime`, its engines installed by `node`'s npm or the PATH's. */
function installed(runtime: string, node?: string): void {
  install({
    root: INSTALL_ROOT.linux, state: HELPER_STATE, uid, runtime,
    ...node === undefined ? {} : { node },
    bundles: { helper: join(out, "helper.mjs"), runner: join(out, "helped-runner.mjs") },
    engines: [...served().values()]
      .filter((record) => record.cli?.install.manager === "npm"
        && existsSync(join(locks, record.id, "package-lock.json")))
      .map((record) => ({ record, locks: join(locks, record.id) })),
    unit: args.includes("--no-unit") ? null : "/etc/systemd/system/tinyassets-helper.service",
  });
}

if (named !== undefined) {
  installed(named);
} else {
  // Fetched under the helper's own state, which root alone writes, never `TMPDIR` (the user's,
  // under `sudo -E`), and gone once the install is done or fails (`withFetchedNode`).
  await withFetchedNode(join(HELPER_STATE, "fetch"),
                        (node) => installed(join(node, "bin", "node"), node));
}
console.log(`installed at ${INSTALL_ROOT.linux}, for uid ${uid}`);
