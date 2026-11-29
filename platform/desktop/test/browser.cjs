// The owner's own browser in the desktop app's end-to-end test (`app.e2e.mjs`): a bare
// Electron window, a process and a cookie jar of its own, which the test drives to the
// address the desktop app asked the system to open.
"use strict";
const { app, BrowserWindow } = require("electron");

app.whenReady().then(() => {
  // Held to its size: with no display, a window is laid out at the headless screen's, 1x1.
  new BrowserWindow({ width: 800, height: 600, minWidth: 800, minHeight: 600 })
    .loadURL("about:blank");
});
