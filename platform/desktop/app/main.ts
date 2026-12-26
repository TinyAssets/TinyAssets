/**
 * The TinyAssets desktop app's main process (ADR-040 decision 8): one instance per computer,
 * its owner's sign-in (`account.ts`), this computer's pairing and its link (`pairing.ts`), and
 * its window (`window.ts`), and while paired its device runner (`runner-host.ts`), kept running
 * past its window, with its tray, a quit that asks while a run is going and waits for the
 * runner's stop (`lifecycle.ts`), and this computer kept awake for its runs by the owner's
 * setting (`awake.ts`), and the folders the owner grants its runs (`folders.ts`).
 *
 * Its start is a continuation of `whenReady`, not a top-level `await`: Electron's ready waits
 * for the entry module to finish evaluating when a loader is attached (Playwright's), so a
 * module awaiting ready at its top would wait on itself.
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { app, dialog } from "electron";

import { cacheFolder, dataFolder, deviceLayout, deviceSystem } from "../runner/layout.ts";
import { Owner } from "./account.ts";
import { KeepAwake } from "./awake.ts";
import { RunsAtOnce } from "./capacity.ts";
import { appOwnPaths, Folders } from "./folders.ts";
import { runOn } from "./lifecycle.ts";
import { Pairing, type Replacing } from "./pairing.ts";
import { runnerAt } from "./runner-bundle.ts";
import { RunnerHost } from "./runner-host.ts";
import { type DeviceStore, HelperStore, KeychainStore } from "./store.ts";
import { refusedStart } from "./switches.ts";
import { openWindow, registerPageScheme } from "./window.ts";

/**
 * Where this computer's device is kept (`store.ts`): the protected install's helper where one
 * runs, handed the owner's runs at once (`capacity`) and the folders they grant (`folders`),
 * which then runs the runner (`helper`);
 * else the keychain at `file`, the app's own host running it. A device the keychain kept from
 * before the helper is never handed to it (its key was where any process of the user's could
 * copy it): the helper's own pairing replaces it, revoking that key, once the owner approves
 * (`device-root-install.md` §12).
 */
async function deviceStore(file: string, capacity: RunsAtOnce, folders: Folders):
    Promise<{ store: DeviceStore; helper: HelperStore | null; replacing: Replacing | null }> {
  const local = new KeychainStore(file);
  const helper = await HelperStore.connect(capacity, folders);
  if (helper === null) {
    return { store: local, helper, replacing: null };
  }
  const kept = await helper.open() === null && await local.can() ? await local.open() : null;
  return { store: helper, helper,
           replacing: kept === null || kept === "unreadable" ? null
             : { device_id: kept.device_id, name: kept.name, forget: () => local.forget() } };
}

/**
 * The app's own data (`userData`: its kept sign-in, its keychain-kept device, the owner's
 * runs at once, keep awake and granted folders, Chromium's profile), in a folder of its own
 * under its runner's (`runner/layout.ts`), the user's alone. Electron scopes the instance lock
 * below to `userData`, whose default is named by the app's name (a run from this tree's
 * `@tinyassets/desktop`, a packaged app's `TinyAssets`), while the runner's folder is one by
 * system: so one name decides both, and any two runs of the app on one computer share one
 * lock, as they share one runner's folder.
 */
const data = dataFolder(deviceSystem(), process.env);
const userData = join(data, "app");
mkdirSync(userData, { recursive: true, mode: 0o700 });
app.setPath("userData", userData);

/**
 * The runner's bundle and the SHA-256 it was built with (`runner-bundle.ts`), from the app's
 * root: in a packaged app, its archive (`app.asar`), which holds the SHA-256, the bundle beside
 * it in `app.asar.unpacked` (`build/package.mjs`); in a run from this tree, `out/`.
 */
const runner = runnerAt(dirname(import.meta.dirname));

/** The app stopped at once, `title` and `error` shown first: it never runs on regardless. */
function stopped(title: string, error: unknown): void {
  dialog.showErrorBox(title, error instanceof Error ? error.message : String(error));
  app.exit(1);
}

// A packaged app given a switch that opens its window to another process (`switches.ts`) says
// so where it was started, not in a dialog, which would wait on whoever started it so.
const refused = refusedStart(app.isPackaged, (name) => app.commandLine.hasSwitch(name));
if (refused !== null) {
  console.error(refused);
  app.exit(1);
} else if (!app.requestSingleInstanceLock()) {
  // A second launch shows the first (`lifecycle.ts`), so two never hold the same sign-in.
  app.quit();
} else {
  // Reached while unpaired, and once a quit has begun: a paired window otherwise hides at its
  // close (`lifecycle.ts`).
  app.on("window-all-closed", () => app.quit());
  registerPageScheme();
  app.whenReady()
    .then(async () => {
      const owner = await Owner.open(join(userData, "signin.bin"));
      const capacity = await RunsAtOnce.open(join(userData, "capacity.bin"));
      const folders = await Folders.open(join(userData, "folders.bin"),
                                         appOwnPaths(deviceLayout(data,
                                           cacheFolder(deviceSystem(), process.env),
                                           runner.node)));
      const { store, helper, replacing } = await deviceStore(join(userData, "device.bin"),
                                                             capacity, folders);
      const pairing = await Pairing.open(store, owner, join(userData, "pairing.txt"),
                                         replacing);
      const host = new RunnerHost(pairing, runner, capacity, folders,
                                  (error) => stopped("TinyAssets stopped its runner", error));
      // The runs going here, and the engines the window shows and signs in, from whichever
      // runs the runner: the helper, else the app's host.
      const runs = helper ?? host;
      const awake = await KeepAwake.open(join(userData, "awake.bin"), runs);
      // At the quit, once, beside the runner's stop: the helper's session ends by the app's
      // word, not by its process's exit (`store.ts`), which stops its runner as the host's own
      // is stopped (`helper.ts` `#stop`), the helper relaying its runs' ends past this app's exit.
      const window = await openWindow(owner, pairing, runs, capacity, awake, folders);
      runOn(window, pairing, runs, awake, () => {
        helper?.close();
        return host.stop();
      });
    })
    .catch((error: unknown) => stopped("TinyAssets could not start", error));
}
