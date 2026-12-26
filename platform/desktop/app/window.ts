/**
 * The app's one window: a page of this app's own (`page/`), never a remote one, so it runs
 * only code shipped with the app. It is served from the app's own scheme (`app://page/`), not
 * `file:`, whose pages may read any file the user can, and only the page folder's files are
 * served there. It holds no Node, an isolated context and the OS sandbox, and reaches the main
 * process only through the preload's few calls, each answered only to that window's own page.
 * Nothing in it navigates or opens a window: the owner's TinyAssets app opens in the owner's
 * browser, as the sign-in does, and so does an engine's vendor sign-in page, only on the
 * owner's click and only as its record pins it (`RunnerHost.signinPage`). Every web
 * permission is refused. (Electron's security
 * checklist, https://www.electronjs.org/docs/latest/tutorial/security, items 3 to 18 as they
 * apply to a local page; `guards/security.test.ts` holds the source to them.)
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, net, type OpenDialogOptions,
  protocol, session, shell,
} from "electron";

import { APP_RESOURCE } from "../../contract/src/identity.ts";
import { SIGNIN_REFUSALS } from "../../sources/src/signin.ts";
import { type Owner, Refused } from "./account.ts";
import type { KeepAwake, KeepAwakeView } from "./awake.ts";
import type { RunsAtOnce, RunsAtOnceView } from "./capacity.ts";
import { type Folders, type FoldersView, GrantRefused } from "./folders.ts";
import { type Pairing, PairingFailed, type PairingView } from "./pairing.ts";
import { installable, installProtected } from "./install.ts";
import type { EngineHost } from "./engines.ts";
import { SignInFailed } from "./signin.ts";

const HERE = import.meta.dirname;
const SCHEME = "app";
const PAGE_URL = `${SCHEME}://page/index.html`;

/** The app's own scheme, made a secure, standard one: called before the app is ready. */
export function registerPageScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME,
                                          privileges: { standard: true, secure: true } }]);
}

/** The page folder's files at `app://page/<name>`, and nothing else. */
function servePage(): void {
  protocol.handle(SCHEME, (request) => {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    if (url.host !== "page" || !/^[\w-]+\.(?:html|js|css)$/.test(name)) {
      return new Response("not found", { status: 404 });
    }
    return net.fetch(pathToFileURL(join(HERE, "page", name)).href);
  });
}

/**
 * What the window shows, as its page reads it (`page/window.js`): this computer's pairing too,
 * each engine its runner installs here (`EngineHost.engines`; null while none runs), whether
 * the owner installs them from here (`installs`), the last report of an engine's sign-in or
 * sign-out here (`EngineHost.signin`), a refusal's reason in words (`said`), the owner's runs
 * at once (`capacity.ts`), their keep awake with how many runs are going here (`awake.ts`),
 * and the folders they granted this computer's runs (`folders.ts`).
 */
export type View = { readonly device: PairingView; readonly engines: unknown;
                     readonly installs: boolean;
                     readonly signin: unknown; readonly capacity: RunsAtOnceView;
                     readonly awake: KeepAwakeView; readonly folders: FoldersView } & (
  | { readonly kind: "signed-out"; readonly kept: boolean; readonly said: string | null }
  | { readonly kind: "signing-in"; readonly kept: boolean }
  | { readonly kind: "signed-in"; readonly kept: boolean; readonly said: string | null;
      readonly account: unknown; readonly runs: unknown });

/** The words a failure is shown in: the doors' or the sign-in's own, else the network's. */
function said(error: unknown): string {
  if (error instanceof SignInFailed || error instanceof PairingFailed) {
    return error.message;
  }
  if (error instanceof Refused) {
    return `TinyAssets answered: ${error.message}.`;
  }
  return `TinyAssets could not be reached: ${error instanceof Error ? error.message : error}.`;
}

/** Whether `engine` is an engine's id as a record names it. */
function engineId(engine: unknown): engine is string {
  return typeof engine === "string" && /^[a-z0-9-]{1,64}$/.test(engine);
}

/**
 * Quit TinyAssets, the page's way out where the desktop shows no tray, answered to each call
 * `ours` lets through: the app's own quit, so a run going here is asked about first
 * (`lifecycle.ts`). The window test's page is answered by it too (`test/window-fixture.cjs`).
 */
export function answerQuit(ours: (event: IpcMainInvokeEvent) => void): void {
  ipcMain.handle("desktop:quit", (event) => {
    ours(event);
    app.quit();
  });
}

/**
 * The owner's grant of a folder, and withdrawal, answered to each call `ours` lets through,
 * `told` each act's failure in words, or null. A folder is granted only as the owner picks it in
 * the system's own folder picker, one at a time, over the asking window: the page sends no path,
 * so nothing in it, nor an agent, can grant one. A withdrawal names the path the page shows, and
 * only ever takes reach away. The window test's page is answered by it too
 * (`test/window-fixture.cjs`).
 */
export function answerFolders(ours: (event: IpcMainInvokeEvent) => void, folders: Folders,
                              told: (failure: string | null) => void): void {
  ipcMain.handle("desktop:grant-folder", async (event) => {
    ours(event);
    told(null);
    const asking = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = { title: "Grant a folder", buttonLabel: "Grant",
                                         properties: ["openDirectory", "createDirectory"] };
    const picked = await (asking === null ? dialog.showOpenDialog(options)
      : dialog.showOpenDialog(asking, options));
    if (picked.canceled || picked.filePaths.length !== 1) {
      return;
    }
    const [folder] = picked.filePaths as [string];
    try {
      await folders.grant(folder);
      told(null);
    } catch (error) {
      told(error instanceof GrantRefused ? `${folder} was not granted. ${error.message}`
        : `${folder} was not granted: ${error instanceof Error ? error.message
          : String(error)}.`);
    }
  });
  ipcMain.handle("desktop:withdraw-folder", async (event, folder: unknown) => {
    ours(event);
    told(null);
    if (typeof folder !== "string") {
      return;
    }
    try {
      await folders.withdraw(folder);
      told(null);
    } catch (error) {
      told(`${folder} was not withdrawn: ${error instanceof Error ? error.message
        : String(error)}.`);
    }
  });
}

/** Every navigation and new window of every web contents refused, and every permission. */
function lockDown(): void {
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.on("will-frame-navigate", (event) => event.preventDefault());
    contents.on("will-redirect", (event) => event.preventDefault());
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) =>
    answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

/**
 * The window, its engines and their asks `host`'s: the app's own runner's host, or the
 * protected install's helper, whichever runs this computer's runner (`engines.ts`).
 */
export async function openWindow(owner: Owner, pairing: Pairing, host: EngineHost,
                                 capacity: RunsAtOnce, awake: KeepAwake, folders: Folders):
    Promise<BrowserWindow> {
  servePage();
  lockDown();
  const window = new BrowserWindow({
    width: 900, height: 640, minWidth: 420, minHeight: 480, title: "TinyAssets",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true,
                      preload: join(HERE, "preload.cjs") },
  });
  /**
   * Why the owner's last act failed, or why the app opened signed out though a sign-in was
   * kept, shown until their next act begins.
   */
  let failure: string | null = owner.forgotten;

  const view = async (): Promise<View> => {
    const shown = failure;
    const paired = await pairing.view();
    const device = paired.state === "paired" ? { ...paired, installable: installable() }
      : paired;
    const report = host.signin as { readonly reason?: unknown } | null;
    const here = { device, engines: host.engines, installs: host.installs,
                   capacity: capacity.view(),
                   awake: awake.view(), folders: folders.view(),
                   signin: report === null ? null : { ...report,
                     said: typeof report.reason === "string"
                       && Object.hasOwn(SIGNIN_REFUSALS, report.reason)
                       ? SIGNIN_REFUSALS[report.reason as keyof typeof SIGNIN_REFUSALS]
                       : null } };
    if (owner.signingIn) {
      return { ...here, kind: "signing-in", kept: owner.kept };
    }
    if (owner.signedIn) {
      try {
        const [account, runs] = await Promise.all([owner.read("account"), owner.read("runs")]);
        return { ...here, kind: "signed-in", kept: owner.kept, said: shown, account, runs };
      } catch (error) {
        if (!owner.signedIn) {
          return { ...here, kind: "signed-out", kept: owner.kept, said: said(error) };
        }
        return { ...here, kind: "signed-in", kept: owner.kept, said: said(error),
                 account: null, runs: null };
      }
    }
    return { ...here, kind: "signed-out", kept: owner.kept, said: shown };
  };
  const changed = () => {
    if (!window.isDestroyed()) {
      window.webContents.send("desktop:changed");
    }
  };
  pairing.on("changed", changed);
  host.on("changed", changed);
  capacity.on("changed", changed);
  awake.on("changed", changed);
  folders.on("changed", changed);
  /** A call from anything but this window's own page is refused. */
  const ours = (event: IpcMainInvokeEvent): void => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
        || event.senderFrame.url !== PAGE_URL) {
      throw new Error("only the app's own page calls the app");
    }
  };

  let viewed = false;
  ipcMain.handle("desktop:view", async (event) => {
    ours(event);
    const shown = await view();
    if (!viewed) {
      viewed = true;
      // Said once, so the packaged app's launch check (`test/packaged.mjs`) sees its page's
      // script and preload run, which it reads no other way.
      console.log(`the window's page asked for its first view: ${shown.kind}`);
    }
    return shown;
  });
  ipcMain.handle("desktop:sign-in", (event) => {
    ours(event);
    failure = null;
    owner.signIn().catch((error: unknown) => {
      failure = said(error);
    }).finally(changed);
    changed();
  });
  ipcMain.handle("desktop:cancel", (event) => {
    ours(event);
    owner.cancel();
  });
  // Signing out unpairs this computer first: what the sign-in paired leaves with it.
  ipcMain.handle("desktop:sign-out", async (event) => {
    ours(event);
    failure = null;
    try {
      await pairing.unpair();
      await owner.signOut();
    } catch (error) {
      failure = `You are still signed in. ${said(error)}`;
    }
    changed();
  });
  ipcMain.handle("desktop:pair", (event) => {
    ours(event);
    failure = null;
    pairing.pair().catch((error: unknown) => {
      failure = said(error);
    }).finally(changed);
  });
  ipcMain.handle("desktop:cancel-pairing", (event) => {
    ours(event);
    pairing.cancel();
  });
  ipcMain.handle("desktop:unpair", async (event) => {
    ours(event);
    failure = null;
    try {
      await pairing.unpair();
    } catch (error) {
      failure = `This computer is still paired. ${said(error)}`;
    }
    changed();
  });
  ipcMain.handle("desktop:install", async (event) => {
    ours(event);
    failure = null;
    try {
      await installProtected();
    } catch (error) {
      failure = `The protected copy was not installed. ${said(error)}`;
      changed();
    }
  });
  // An engine's install, sign-in or sign-out, by its id: the runner takes only a record's
  // (`DeviceRunner`).
  for (const type of ["install", "login", "logout"] as const) {
    ipcMain.handle(`desktop:engine-${type}`, (event, engine: unknown) => {
      ours(event);
      if (engineId(engine)) {
        host.askRunner({ type, engine });
      }
    });
  }
  // A code the owner pasted, for that engine's sign-in's CLI alone: never kept or logged.
  ipcMain.handle("desktop:engine-code", (event, engine: unknown, code: unknown) => {
    ours(event);
    if (engineId(engine) && typeof code === "string") {
      host.askRunner({ type: "code", engine, code });
    }
  });
  ipcMain.handle("desktop:engine-cancel", (event) => {
    ours(event);
    host.askRunner({ type: "cancel-login" });
  });
  // The owner's runs at once, held to its range here again (`RunsAtOnce.set`), whatever the
  // page sent: one off it changes nothing, and says why.
  ipcMain.handle("desktop:capacity", async (event, value: unknown) => {
    ours(event);
    failure = null;
    try {
      await capacity.set(value);
    } catch (error) {
      failure = `Runs at once was not set: ${error instanceof Error ? error.message
        : String(error)}.`;
    }
    changed();
  });
  // The owner's keep awake, on (true) or off (null), held to that here again
  // (`KeepAwake.set`), whatever the page sent.
  ipcMain.handle("desktop:keep-awake", async (event, value: unknown) => {
    ours(event);
    failure = null;
    try {
      await awake.set(value);
    } catch (error) {
      failure = `Keep this computer awake was not set: ${error instanceof Error ? error.message
        : String(error)}.`;
    }
    changed();
  });
  answerFolders(ours, folders, (shown) => {
    failure = shown;
    changed();
  });
  ipcMain.handle("desktop:signin-page", async (event) => {
    ours(event);
    failure = null;
    try {
      await shell.openExternal(host.signinPage());
    } catch (error) {
      failure = "The sign-in page was not opened: " +
        `${error instanceof Error ? error.message : String(error)}.`;
      changed();
    }
  });
  ipcMain.handle("desktop:open-app", async (event) => {
    ours(event);
    await shell.openExternal(APP_RESOURCE);
  });
  answerQuit(ours);

  await window.loadURL(PAGE_URL);
  return window;
}
