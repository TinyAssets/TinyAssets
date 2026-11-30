/**
 * The TinyAssets desktop app's main process (ADR-040 decision 8): one instance per computer,
 * its owner's sign-in (`account.ts`), this computer's pairing and its link (`pairing.ts`), and
 * its window (`window.ts`), and while paired its device runner (`runner-host.ts`). What keeps
 * it awake and grants it folders comes in later PRs
 * (`docs/decisions/untangle-2026-11/desktop-app.md`).
 *
 * Its start is a continuation of `whenReady`, not a top-level `await`: Electron's ready waits
 * for the entry module to finish evaluating when a loader is attached (Playwright's), so a
 * module awaiting ready at its top would wait on itself.
 */
import { join } from "node:path";

import { app, type BrowserWindow, dialog } from "electron";

import { Owner } from "./account.ts";
import { Pairing } from "./pairing.ts";
import { RunnerHost } from "./runner-host.ts";
import { type DeviceStore, HelperStore, KeychainStore } from "./store.ts";
import { openWindow, registerPageScheme } from "./window.ts";

/**
 * Where this computer's device is kept (`store.ts`): the protected install's helper where one
 * runs, a device the keychain kept from before handed to it once and forgotten here; else the
 * keychain at `file`.
 */
async function deviceStore(file: string): Promise<DeviceStore> {
  const local = new KeychainStore(file);
  const helper = await HelperStore.connect();
  if (helper === null) {
    return local;
  }
  if (await helper.open() === null && await local.can()) {
    const kept = await local.open();
    if (kept !== null && kept !== "unreadable" && await helper.keep(kept)) {
      await local.forget();
    }
  }
  return helper;
}

// A second launch focuses the first, so two never hold the same sign-in.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let window: BrowserWindow | null = null;
  app.on("second-instance", () => {
    if (window !== null && !window.isDestroyed()) {
      if (window.isMinimized()) {
        window.restore();
      }
      window.focus();
    }
  });
  app.on("window-all-closed", () => app.quit());
  registerPageScheme();
  app.whenReady()
    .then(async () => {
      const owner = await Owner.open(join(app.getPath("userData"), "signin.bin"));
      const pairing = await Pairing.open(await deviceStore(join(app.getPath("userData"),
                                                                "device.bin")), owner);
      const host = new RunnerHost(pairing,
                                  join(import.meta.dirname, "..", "out", "device-runner.mjs"));
      app.on("will-quit", () => host.stop());
      window = await openWindow(owner, pairing);
    })
    .catch((error: unknown) => {
      dialog.showErrorBox("TinyAssets could not start",
                          error instanceof Error ? error.message : String(error));
      app.exit(1);
    });
}
