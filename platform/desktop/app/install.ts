/**
 * The app's offer of the protected install (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §9, §13): on Linux, TinyAssets' release page, opened in the owner's
 * browser, where its fresh-download installer is. The app never installs from its own files:
 * root installs only a signed release, and an agent that changed this app's copy changes
 * nothing that release holds. macOS's is its signed `.pkg`, owed with its slice; nothing else
 * asks.
 */
import { shell } from "electron";

import { RELEASES_PAGE } from "../install/release.ts";

/** Whether this computer can be offered the protected install now: Linux. */
export function installable(): boolean {
  return process.platform === "linux";
}

/** TinyAssets' release page opened in the owner's browser, where its installer is. */
export async function installProtected(): Promise<void> {
  if (!installable()) {
    throw new Error("This computer can't be offered the protected install yet.");
  }
  await shell.openExternal(RELEASES_PAGE);
}
