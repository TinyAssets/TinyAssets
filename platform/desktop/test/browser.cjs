// The owner's own browser in the desktop app's end-to-end test (`app.e2e.mjs`): a bare
// Electron window, a process and a cookie jar of its own, which the test drives to the
// address the desktop app asked the system to open.
"use strict";
const { app, BrowserWindow } = require("electron");

app.whenReady().then(() => {
  new BrowserWindow({ width: 800, height: 600 }).loadURL("about:blank");
});
