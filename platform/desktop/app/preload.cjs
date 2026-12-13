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
  installEngine: (engine) => ipcRenderer.invoke("desktop:engine-install", engine),
  signInEngine: (engine) => ipcRenderer.invoke("desktop:engine-login", engine),
  sendCode: (engine, code) => ipcRenderer.invoke("desktop:engine-code", engine, code),
  cancelSignIn: () => ipcRenderer.invoke("desktop:engine-cancel"),
  signOutEngine: (engine) => ipcRenderer.invoke("desktop:engine-logout", engine),
  openSigninPage: () => ipcRenderer.invoke("desktop:signin-page"),
  setCapacity: (capacity) => ipcRenderer.invoke("desktop:capacity", capacity),
  setKeepAwake: (on) => ipcRenderer.invoke("desktop:keep-awake", on),
  grantFolder: () => ipcRenderer.invoke("desktop:grant-folder"),
  withdrawFolder: (folder) => ipcRenderer.invoke("desktop:withdraw-folder", folder),
  quit: () => ipcRenderer.invoke("desktop:quit"),
  onChanged: (callback) => {
    ipcRenderer.removeAllListeners("desktop:changed");
    ipcRenderer.on("desktop:changed", () => callback());
  },
});
