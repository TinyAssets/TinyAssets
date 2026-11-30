/**
 * The app's offer of the protected install (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §9): on Linux, the installer run as root by `pkexec`, polkit's own
 * administrator dialog, one prompt; then the app starts again, so it finds the helper and hands
 * it the device the keychain kept (`main.ts`). macOS's is its signed `.pkg`, owed with its
 * slice; nothing else asks.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { app } from "electron";

/** The built installer's entry (`build/runner.mjs`, `install/installer.sh`). */
const INSTALLER = join(import.meta.dirname, "..", "out", "installer.sh");

/** Whether this computer can be offered the protected install now: Linux, with `pkexec`. */
export function installable(): boolean {
  return process.platform === "linux" && existsSync(INSTALLER)
    && spawnSync("sh", ["-c", "command -v pkexec"], { stdio: "ignore" }).status === 0;
}

/**
 * The installer run as root through polkit's dialog, for this user; the app started again once
 * it is installed. A refused prompt or a failed install throws, and nothing changes.
 */
export async function installProtected(): Promise<void> {
  if (!installable()) {
    throw new Error("This computer can't be offered the protected install yet.");
  }
  const code = await new Promise<number | null>((resolve) => {
    // The entry starts the installer on a clean environment, this app's binary run as Node.
    const child = spawn("pkexec", ["/bin/sh", INSTALLER, "--electron", process.execPath,
                                   "--uid", String(process.getuid?.())],
                        { stdio: "inherit" });
    child.once("error", () => resolve(null));
    child.once("exit", resolve);
  });
  if (code !== 0) {
    throw new Error(code === 126 || code === 127 ? "The administrator's prompt was declined."
      : "The installer did not finish.");
  }
  app.relaunch();
  app.exit(0);
}
