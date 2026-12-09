// The desktop window's own page (`app/page/`) with its own preload, on a view the test sets
// (`window.e2e.mjs`), not the app's: its main process answers the page's `view` with
// `globalThis.view`, and the test repaints it by sending `desktop:changed`. Each engine the
// page asks to install is kept, in order, in `globalThis.installs`.
"use strict";
const { join } = require("node:path");
const { app, BrowserWindow, ipcMain } = require("electron");

const APP = join(__dirname, "..", "app");
globalThis.view = null;
globalThis.installs = [];

app.whenReady().then(() => {
  ipcMain.handle("desktop:view", () => globalThis.view);
  ipcMain.handle("desktop:install-engine", (_event, engine) => {
    globalThis.installs.push(engine);
  });
  const shown = new BrowserWindow({ show: false, webPreferences: {
    preload: join(APP, "preload.cjs"), sandbox: true, contextIsolation: true,
    nodeIntegration: false } });
  shown.loadFile(join(APP, "page", "index.html"));
});
