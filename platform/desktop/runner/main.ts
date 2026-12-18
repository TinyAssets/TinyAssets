/**
 * The device runner's entry in the desktop app's utility process (Electron's `utilityProcess`,
 * a Node child of the app's main process; `app/runner-host.ts` forks it). Its messages, by
 * `process.parentPort`:
 *
 * - down: `{type: "open", key, node, capacity, folders}` first (the device's key, from the
 *   keychain, the Node its hooks run on, the one the app carries, `app/runner-bundle.ts`, the
 *   owner's runs at once, null for off, and the folders they granted, none empty), then each
 *   link frame `{type: "frame", frame}`, the link's state `{type: "link", up}`, the owner's
 *   runs at once as they set it again `{type: "capacity", capacity}`, the folders as they
 *   grant or withdraw one `{type: "folders", folders}`, the owner's asks from the app's window
 *   (`Ask`): `{type: "install", engine}`, `{type: "login", engine}`, `{type: "code", engine,
 *   code}` (a pasted code, for that sign-in's CLI alone), `{type: "cancel-login"}` and
 *   `{type: "logout", engine}`, and at the end `{type: "stop"}`, its runs ended, then its exit
 *   (`exitStopped`), as at a SIGTERM;
 * - up: `{type: "reattach"}`, for a fresh link and so a fresh check, `{type: "ready"}`,
 *   `{type: "engines", engines}`, each engine as the window shows it (`EngineRow`), once open,
 *   at each step of an install and at each sign-in's or sign-out's end,
 *   `{type: "signin", ...}`, each report of a sign-in or sign-out (`SigninReport`), and
 *   `{type: "runs", live}`, how many runs it holds, at each launch and each end.
 *
 * Its calls to the doors go by Electron's `net.fetch`, Chromium's network in this process
 * (the owner's system proxy and certificate store), as the app's own calls do.
 */
import { net } from "electron";

import { sha256Hex } from "../../contract/src/digest.ts";

import { confinement } from "./confine.ts";
import { type Ask, DeviceRunner, type Frame, type Told } from "./device.ts";
import { cacheFolder, dataFolder, deviceLayout, deviceSystem } from "./layout.ts";
import { exitStopped } from "./stop.ts";

/** The hook program built into this bundle (`build/runner.mjs`, from `hook-entry.ts`). */
declare const TA_HOOK_PROGRAM: string;

type Down =
  | { readonly type: "open"; readonly key: string; readonly node: string;
      readonly capacity: number | null; readonly folders: readonly string[] }
  | { readonly type: "frame"; readonly frame: Frame }
  | { readonly type: "link"; readonly up: boolean }
  | { readonly type: "capacity"; readonly capacity: number | null }
  | { readonly type: "folders"; readonly folders: readonly string[] }
  | { readonly type: "stop" }
  | Ask;

const port = process.parentPort;
let runner: DeviceRunner | null = null;
/** What came before the runner was open, in order. */
const waiting: Handled[] = [];

/** What the open runner takes: all but its open and its stop. */
type Handled = Exclude<Down, { readonly type: "open" | "stop" }>;

function handle(message: Handled): void {
  if (runner === null) {
    waiting.push(message);
    return;
  }
  if (message.type === "frame") {
    void runner.frame(message.frame).catch((error: unknown) =>
      console.error("a frame down the link failed here", error));
  } else if (message.type === "link") {
    runner.link(message.up);
  } else if (message.type === "capacity") {
    runner.capacity = message.capacity;
  } else if (message.type === "folders") {
    runner.folders = message.folders;
  } else {
    runner.ask(message, tell);
  }
}

/** What the runner tells of the owner's asks, told to the host. */
function tell(told: Told): void {
  port.postMessage(told);
}

// The system's own stop, at a logout or a shutdown, is its host's: the same end.
process.on("SIGTERM", () => exitStopped(runner));

port.on("message", (event: { data: Down }) => {
  const message = event.data;
  if (message.type === "stop") {
    exitStopped(runner);
    return;
  }
  if (message.type !== "open") {
    handle(message);
    return;
  }
  const layout = deviceLayout(dataFolder(deviceSystem(), process.env),
                              cacheFolder(deviceSystem(), process.env), message.node);
  void confinement(deviceSystem(), layout).then((confined) => DeviceRunner.open({
    layout, key: message.key, confinement: confined,
    fetch: (url, init) => net.fetch(url, init),
    reattach: () => port.postMessage({ type: "reattach" }),
    live: (count) => port.postMessage({ type: "runs", live: count }),
    capacity: message.capacity,
    folders: message.folders,
    program: { text: TA_HOOK_PROGRAM, digest: sha256Hex(TA_HOOK_PROGRAM) },
    // The app's own runner is no protected install's: its device holds no rule kind
    // (`device-root-install.md` §9); the helper's runner is `helped.ts`.
    install: "missing",
  })).then((opened) => {
    runner = opened;
    for (const each of waiting.splice(0)) {
      handle(each);
    }
    // A runner that starts holds no run, so its device's runs are asked of it afresh.
    port.postMessage({ type: "reattach" });
    port.postMessage({ type: "ready" });
    tell({ type: "engines", engines: opened.engines() });
  }, (error: unknown) => {
    console.error("this computer's runner could not start", error);
    process.exit(1);
  });
});
