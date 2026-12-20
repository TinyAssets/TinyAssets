/**
 * The app's offer of the protected install (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §9, §13, §14, `device-install-macos-signed.md`): on Linux and macOS,
 * TinyAssets' release page, opened in the owner's browser, where its installer is (a Mac's signed
 * `TinyAssets-Install.pkg`, or `tinyassets-install`). The app never installs from its own files:
 * root installs only a signed release, and an agent that changed this app's copy changes
 * nothing that release holds. On a Mac whose signed install is there but whose helper's daemon
 * is not yet enabled, it registers the daemon and opens Login Items for its approval instead
 * (`service.ts`); nothing else asks.
 */
import { shell } from "electron";

import { RELEASES_PAGE } from "../install/release.ts";
import { systemOf } from "../install/system.ts";
import { askApproval, serviceState } from "./service.ts";

/** Whether this computer can be offered the protected install now: not Windows, yet. */
export function installable(): boolean {
  return systemOf() !== null;
}

/**
 * The daemon of a Mac's signed install registered and its approval asked for, where it is
 * installed and not enabled; else TinyAssets' release page opened in the owner's browser, where
 * its installer is.
 */
export async function installProtected(): Promise<void> {
  const system = systemOf();
  if (system === null) {
    throw new Error("This computer can't be offered the protected install yet.");
  }
  const state = system.signed === null ? null : await serviceState(system.root);
  if (state !== null && state !== "enabled") {
    await askApproval(system.root);
    return;
  }
  await shell.openExternal(RELEASES_PAGE);
}
