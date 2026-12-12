// The desktop window's own page (`app/page/`) with its own preload, on a view the test sets
// (`window.e2e.mjs`), not the app's: its main process answers the page's `view` with
// `globalThis.view`, and the test repaints it by sending `desktop:changed`. Each engine ask
// the page makes (an install, a sign-in, a code, a cancel, a sign-out, its page opened) is
// kept, in order, in `globalThis.asks`, as its channel's name and its arguments.
//
// With `WINDOW_RUNNER` set (a runner bundle, its SHA-256 beside it), the owner's runs
// at once and keep awake are the app's own (`app/capacity.ts`, `app/awake.ts`), kept in this
// launch's `userData`, and the view shows them; the page's setting of each is asked
// (`capacity`, `keep-awake`) and set as the app's window sets it; and the app's own runner host
// (`app/runner-host.ts`, `globalThis.host`), on a pairing that stands paired with its link
// online, hands the runs at once to that runner and tells keep awake how many runs it holds.
// Each hold keep awake asks of the system (Electron's `powerSaveBlocker`) is kept, in order, in
// `globalThis.blocked`, as `start` with its kind or `stop`, and made. The app past its window
// is the app's own (`app/lifecycle.ts`), its quit held until the host's runner stops, and so is
// the page's Quit TinyAssets (`quit`, answered by `window.ts` `answerQuit`), which quits as the
// app's does, a run going asked about first:
// each question is kept in `globalThis.questions`, and answered by `globalThis.answer`'s button
// (1, "Quit and stop", unless a test sets it).
"use strict";
const { EventEmitter } = require("node:events");
const { join } = require("node:path");
const { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker } = require("electron");

const APP = join(__dirname, "..", "app");
globalThis.view = null;
globalThis.asks = [];
globalThis.blocked = [];
globalThis.questions = [];
globalThis.answer = 1;
dialog.showMessageBox = async (options) => {
  globalThis.questions.push(options.message);
  return { response: globalThis.answer };
};

const { start, stop } = powerSaveBlocker;
Object.assign(powerSaveBlocker, {
  start: (kind) => {
    globalThis.blocked.push(["start", kind]);
    return start.call(powerSaveBlocker, kind);
  },
  stop: (id) => {
    globalThis.blocked.push(["stop"]);
    return stop.call(powerSaveBlocker, id);
  },
});

async function settings(bundle) {
  const { KeepAwake } = await import("../app/awake.ts");
  const { RunsAtOnce } = await import("../app/capacity.ts");
  const { RunnerHost } = await import("../app/runner-host.ts");
  const runs = await RunsAtOnce.open(join(app.getPath("userData"), "capacity.bin"));
  const link = Object.assign(new EventEmitter(), { state: { kind: "online" },
                                                   reattach: () => undefined });
  const pairing = Object.assign(new EventEmitter(), { key: "a-test-key", link, paired: true });
  // It runs while the pairing, which holds it, stands paired.
  globalThis.host = new RunnerHost(pairing, { bundle, digest: `${bundle}.sha256`,
                                              node: process.execPath }, runs, (error) => {
    console.error(error);
    app.exit(1);
  });
  const awake = await KeepAwake.open(join(app.getPath("userData"), "awake.bin"),
                                     globalThis.host);
  awake.on("changed", () =>
    BrowserWindow.getAllWindows()[0]?.webContents.send("desktop:changed"));
  ipcMain.handle("desktop:capacity", async (_event, value) => {
    globalThis.asks.push(["capacity", value]);
    await runs.set(value);
  });
  ipcMain.handle("desktop:keep-awake", async (_event, value) => {
    globalThis.asks.push(["keep-awake", value]);
    await awake.set(value);
  });
  // The app's own quit (`window.ts`), each call let through as this page's (not `app://`).
  const { answerQuit } = await import("../app/window.ts");
  answerQuit(() => {
    globalThis.asks.push(["quit"]);
  });
  return { runs, awake, pairing };
}

app.whenReady().then(async () => {
  const kept = process.env.WINDOW_RUNNER ? await settings(process.env.WINDOW_RUNNER) : null;
  ipcMain.handle("desktop:view", () => kept === null || globalThis.view === null
    ? globalThis.view
    : { ...globalThis.view, capacity: kept.runs.view(), awake: kept.awake.view() });
  for (const ask of ["engine-install", "engine-login", "engine-code", "engine-cancel",
                     "engine-logout", "signin-page"]) {
    ipcMain.handle(`desktop:${ask}`, (_event, ...args) => {
      globalThis.asks.push([ask, ...args]);
    });
  }
  const shown = new BrowserWindow({ show: false, webPreferences: {
    preload: join(APP, "preload.cjs"), sandbox: true, contextIsolation: true,
    nodeIntegration: false } });
  shown.loadFile(join(APP, "page", "index.html"));
  if (kept !== null) {
    const { runOn } = await import("../app/lifecycle.ts");
    runOn(shown, kept.pairing, globalThis.host, kept.awake, () => globalThis.host.stop());
  }
});
