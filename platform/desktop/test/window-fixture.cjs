// The desktop window's own page (`app/page/`) with its own preload, on a view the test sets
// (`window.e2e.mjs`), not the app's: its main process answers the page's `view` with
// `globalThis.view`, and the test repaints it by sending `desktop:changed`. Each engine ask
// the page makes (an install, a sign-in, a code, a cancel, a sign-out, its page opened) is
// kept, in order, in `globalThis.asks`, as its channel's name and its arguments.
//
// With `WINDOW_RUNNER` set (a folder holding a runner bundle and its SHA-256), the owner's runs
// at once is the app's own (`app/capacity.ts`), kept in this launch's `userData`, and the view
// shows it; the page's setting of it is asked (`capacity`) and set as the app's window sets it;
// and the app's own runner host (`app/runner-host.ts`), on a pairing that stands paired with
// its link online, hands it to that runner.
"use strict";
const { EventEmitter } = require("node:events");
const { join } = require("node:path");
const { app, BrowserWindow, ipcMain } = require("electron");

const APP = join(__dirname, "..", "app");
globalThis.view = null;
globalThis.asks = [];

async function runsAtOnce(runner) {
  const { RunsAtOnce } = await import("../app/capacity.ts");
  const { RunnerHost } = await import("../app/runner-host.ts");
  const runs = await RunsAtOnce.open(join(app.getPath("userData"), "capacity.bin"));
  const link = Object.assign(new EventEmitter(), { state: { kind: "online" },
                                                   reattach: () => undefined });
  const pairing = Object.assign(new EventEmitter(), { key: "a-test-key", link });
  const bundle = join(runner, "runner.mjs");
  // It runs while the pairing, which holds it, stands paired.
  new RunnerHost(pairing, { bundle, digest: `${bundle}.sha256`, node: process.execPath }, runs,
                 (error) => {
    console.error(error);
    app.exit(1);
  });
  ipcMain.handle("desktop:capacity", async (_event, value) => {
    globalThis.asks.push(["capacity", value]);
    await runs.set(value);
  });
  return runs;
}

app.whenReady().then(async () => {
  const runs = process.env.WINDOW_RUNNER ? await runsAtOnce(process.env.WINDOW_RUNNER) : null;
  ipcMain.handle("desktop:view", () => runs === null || globalThis.view === null
    ? globalThis.view : { ...globalThis.view, capacity: runs.view() });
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
