// The window's one way to the app (`window.ts`): what it shows, and the owner's acts.
// A sandboxed preload is CommonJS, and the main process answers only the app's own page.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tinyassets", {
  view: () => ipcRenderer.invoke("desktop:view"),
  signIn: () => ipcRenderer.invoke("desktop:sign-in"),
  cancel: () => ipcRenderer.invoke("desktop:cancel"),
  signOut: () => ipcRenderer.invoke("desktop:sign-out"),
  openApp: () => ipcRenderer.invoke("desktop:open-app"),
  pair: () => ipcRenderer.invoke("desktop:pair"),
  cancelPairing: () => ipcRenderer.invoke("desktop:cancel-pairing"),
  unpair: () => ipcRenderer.invoke("desktop:unpair"),
  install: () => ipcRenderer.invoke("desktop:install"),
  installEngine: (engine) => ipcRenderer.invoke("desktop:install-engine", engine),
  onChanged: (callback) => {
    ipcRenderer.removeAllListeners("desktop:changed");
    ipcRenderer.on("desktop:changed", () => callback());
  },
});
