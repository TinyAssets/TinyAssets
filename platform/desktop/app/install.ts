/**
 * The app's offer of the protected install (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §9, §13, §14): on Linux and macOS, TinyAssets' release page, opened
 * in the owner's browser, where its fresh-download installer is. The app never installs from
 * its own files: root installs only a signed release, and an agent that changed this app's
 * copy changes nothing that release holds. macOS's signed `.pkg` is owed with its signed path;
 * nothing else asks.
 */
import { shell } from "electron";

import { RELEASES_PAGE } from "../install/release.ts";
import { systemOf } from "../install/system.ts";

/** Whether this computer can be offered the protected install now: not Windows, yet. */
export function installable(): boolean {
  return systemOf() !== null;
}

/** TinyAssets' release page opened in the owner's browser, where its installer is. */
export async function installProtected(): Promise<void> {
  if (!installable()) {
    throw new Error("This computer can't be offered the protected install yet.");
  }
  await shell.openExternal(RELEASES_PAGE);
}
