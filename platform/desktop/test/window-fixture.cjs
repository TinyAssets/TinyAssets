// The desktop window's own page (`app/page/`) with its own preload, on a view the test sets
// (`window.e2e.mjs`), not the app's: its main process answers the page's `view` with
// `globalThis.view`, and the test repaints it by sending `desktop:changed`. Each engine ask
// the page makes (an install, a sign-in, a code, a cancel, a sign-out, its page opened) is
// kept, in order, in `globalThis.asks`, as its channel's name and its arguments.
"use strict";
const { join } = require("node:path");
const { app, BrowserWindow, ipcMain } = require("electron");

const APP = join(__dirname, "..", "app");
globalThis.view = null;
globalThis.asks = [];

app.whenReady().then(() => {
  ipcMain.handle("desktop:view", () => globalThis.view);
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
});
