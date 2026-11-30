/**
 * The protected install's entry (`install.ts`), run as root by the system's own prompt: from
 * the app, `pkexec` (polkit's dialog); by hand, `sudo`. Linux's, in this slice; macOS's is its
 * `.pkg` (`device-root-install.md` §3).
 *
 *   node out/installer.mjs [--uid <uid>] [--runtime <node>] [--no-unit]
 *
 * The user it registers is the one who asked: `PKEXEC_UID` or `SUDO_UID`, or `--uid`. The
 * bundles are this build's own (`out/`), the engines' locks this tree's (`sources/locks/`).
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { served } from "../../sources/src/served.ts";

import { HELPER_STATE } from "../helper/paths.ts";
import { install } from "./install.ts";
import { INSTALL_ROOT } from "./proof.ts";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

if (process.getuid?.() !== 0) {
  console.error("the protected install is root's to write: run it by pkexec or sudo");
  process.exit(1);
}
const uid = Number(flag("--uid") ?? process.env["PKEXEC_UID"] ?? process.env["SUDO_UID"]);
if (!Number.isInteger(uid) || uid <= 0) {
  console.error("say whose install this is: --uid, or run it by pkexec or sudo as that user");
  process.exit(1);
}
const out = dirname(fileURLToPath(import.meta.url));
const runtime = flag("--runtime")
  ?? spawnSync("sh", ["-c", "command -v node"], { encoding: "utf8" }).stdout.trim();
if (runtime === "" || !existsSync(runtime)) {
  console.error("no Node to install as the runtime: say one with --runtime");
  process.exit(1);
}
const locks = join(out, "..", "..", "sources", "locks");
install({
  root: INSTALL_ROOT.linux, state: HELPER_STATE, uid, runtime,
  bundles: { helper: join(out, "helper.mjs"), runner: join(out, "helped-runner.mjs") },
  engines: [...served().values()]
    .filter((record) => record.cli?.install.manager === "npm"
      && existsSync(join(locks, record.id, "package-lock.json")))
    .map((record) => ({ record, locks: join(locks, record.id) })),
  unit: args.includes("--no-unit") ? null : "/etc/systemd/system/tinyassets-helper.service",
});
console.log(`installed at ${INSTALL_ROOT.linux}, for uid ${uid}`);
