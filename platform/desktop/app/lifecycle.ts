/**
 * The app past its window (`docs/decisions/untangle-2026-11/desktop-keep-awake.md`): while this
 * computer is paired, closing the window hides it and the app runs on, linked, so a run going
 * here goes on; opening TinyAssets again (a second launch, `second-instance`, or the Dock's
 * `activate` on macOS) shows it. Unpaired, closing it lets it close, and the app quits
 * (`main.ts`): nothing runs here to stay for.
 *
 * Its icon in the menu bar or tray (Electron's `Tray`, one on every system) says how many runs
 * are going here, and offers "Show TinyAssets" and "Quit TinyAssets". A desktop may show no tray
 * at all (GNOME Shell shows none without an extension), and the app cannot know it, so the tray
 * is never the only way back: the window says how to come back. A tray that cannot be made, or
 * one with no display to show it on, is said in the log, and the app runs on without it.
 *
 * A quit while a run is going here asks first, "Keep running" its default, since the quit stops
 * that run and it does not finish; it never asks as the system shuts down or logs out
 * (`powerMonitor`'s `shutdown`). Where the runner does not say how many runs it holds (an older
 * protected copy's), none is taken to be going, so the quit does not ask; nor does it once the
 * window is gone, since no window could be shown again.
 *
 * A quit that goes on waits for the runner's stop (`will-quit`, held until `stop` settles), so
 * each run going here ends honestly, its end posted and the owner's app saying TinyAssets quit
 * (`docs/decisions/untangle-2026-11/desktop-quit-settles.md`); its host bounds it (`END_MS`).
 * At the system's shutdown or logout the app holds that off too (`preventDefault` in
 * `powerMonitor`'s `shutdown`, Electron's way to delay it) and quits at once, the same way.
 */
import { join } from "node:path";

import {
  app, type BrowserWindow, dialog, Menu, type MenuItemConstructorOptions,
  type MessageBoxOptions, nativeImage, powerMonitor, Tray,
} from "electron";

import type { KeepAwake, LiveRuns } from "./awake.ts";
import type { Pairing } from "./pairing.ts";

/**
 * The tray's image, from the brand mark (`build/app.mjs` stages it beside the app's main):
 * macOS draws a `Template` image's shape in the menu bar's own colour, and its `@2x` beside it
 * on a Retina display.
 */
const ICON = join(import.meta.dirname, "tray", "trayTemplate.png");

/** The tray's status line: how many runs are going here, and whether it asks to stay awake. */
export function trayStatus(paired: boolean, live: number | null, held: boolean): string | null {
  if (!paired) {
    return "This computer is not paired";
  }
  if (live === null) {
    return null;
  }
  const runs = live === 0 ? "No run going here"
    : live === 1 ? "1 run going here" : `${live} runs going here`;
  return held ? `${runs} · asking this computer to stay awake` : runs;
}

/** What a quit with `live` runs going here asks, and its two answers, "Keep running" first. */
export function quitAsk(live: number): MessageBoxOptions {
  const one = live === 1;
  return {
    type: "warning",
    message: one ? "A run is going on this computer." : `${live} runs are going on this computer.`,
    detail: one ? "If you quit, TinyAssets stops it here and it ends unfinished, marked as " +
      "stopped because TinyAssets quit. To let it finish, close the window instead: TinyAssets " +
      "keeps running without it."
      : "If you quit, TinyAssets stops them here and they end unfinished, marked as stopped " +
        "because TinyAssets quit. To let them finish, close the window instead: TinyAssets " +
        "keeps running without it.",
    buttons: ["Keep running", one ? "Quit and stop it" : "Quit and stop them"],
    defaultId: 0,
    cancelId: 0,
  };
}

/**
 * The app kept running past `window` while `pairing` is paired, its tray told by `runs` and
 * `awake`, a quit while one of `runs` is going asked first, and the quit held until `stop` (the
 * runner's) settles, keep awake let go first.
 */
export function runOn(window: BrowserWindow, pairing: Pairing, runs: LiveRuns,
                      awake: KeepAwake, stop: () => Promise<void>): void {
  /** A quit has begun: the window closes, and nothing asks again. */
  let quitting = false;
  /** The system is shutting down or logging out: a quit never asks. */
  let shutdown = false;
  /** The quit's question is open: a second quit asks nothing more. */
  let asking = false;
  /** The runner's stop, once a quit reached `will-quit`; the quit goes on once it settles. */
  let stopping: Promise<void> | null = null;
  let stopped = false;

  const show = () => {
    if (window.isDestroyed()) {
      return;
    }
    if (window.isMinimized()) {
      window.restore();
    }
    window.show();
    window.focus();
  };
  app.on("second-instance", show);
  app.on("activate", show);
  window.on("close", (event) => {
    if (!quitting && pairing.paired) {
      event.preventDefault();
      window.hide();
    }
  });
  // Electron's types give this listener no argument, but it is handed the event whose
  // `preventDefault` holds the system's shutdown off (its `PowerMonitor::ShouldShutdown`).
  powerMonitor.on("shutdown", ((event: Electron.Event) => {
    event.preventDefault();
    shutdown = true;
    app.quit();
  }) as () => void);
  app.on("before-quit", (event) => {
    const live = runs.live ?? 0;
    // Once the window is gone (closed unpaired, `window-all-closed`), nothing could bring it
    // back, so the quit never waits on a question there: no app is left running without one.
    if (quitting || shutdown || live === 0 || window.isDestroyed()) {
      quitting = true;
      return;
    }
    event.preventDefault();
    if (asking) {
      return;
    }
    asking = true;
    void dialog.showMessageBox(quitAsk(live)).then(({ response }) => {
      asking = false;
      if (response === 1) {
        quitting = true;
        app.quit();
      }
    });
  });
  app.on("will-quit", (event) => {
    if (stopped) {
      return;
    }
    event.preventDefault();
    if (stopping !== null) {
      return;
    }
    awake.stop();
    stopping = stop().catch((error: unknown) => {
      console.error("TinyAssets's runner did not stop cleanly", error);
    }).then(() => {
      stopped = true;
      // Asked again only once this `will-quit` has returned: Electron runs its microtasks
      // before it lets go of the quit it holds (`Browser::NotifyAndShutdown`), and drops an
      // `app.quit()` made meanwhile, so a stop already settled (no runner) would hang the quit.
      setImmediate(() => app.quit());
    });
  });

  let tray: Tray;
  try {
    // With no display, Chromium's tray on Linux falls back to GTK's, which aborts the whole app
    // (a fatal `Gtk-ERROR`, not an exception: measured in CI, `desktop-keep-awake.md`).
    if (app.commandLine.getSwitchValue("ozone-platform") === "headless") {
      throw new Error("Electron runs with no display here (--ozone-platform=headless)");
    }
    const image = nativeImage.createFromPath(ICON);
    if (image.isEmpty()) {
      throw new Error(`its image is not at ${ICON}`);
    }
    tray = new Tray(image);
  } catch (error) {
    console.error("TinyAssets has no icon in the menu bar or tray here: " +
                  `${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  // Said once made, from a non-empty image, so the packaged app's launch check
  // (`test/packaged.mjs`) can hold the real tray's image to the staged one.
  console.log(`the icon in the menu bar or tray is made, from ${ICON}`);
  tray.setToolTip("TinyAssets");
  const menu = () => {
    const status = trayStatus(pairing.paired, runs.live, awake.view().held);
    const items: MenuItemConstructorOptions[] = [
      { label: "Show TinyAssets", click: show },
      { label: "Quit TinyAssets", click: () => app.quit() },
    ];
    tray.setContextMenu(Menu.buildFromTemplate(status === null ? items
      : [{ label: status, enabled: false }, { type: "separator" }, ...items]));
  };
  menu();
  pairing.on("changed", menu);
  awake.on("changed", menu);
}
