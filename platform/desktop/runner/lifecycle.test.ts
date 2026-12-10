/**
 * The app past its window (`app/lifecycle.ts`), Electron's `app`, `dialog`, `powerMonitor` and
 * `Tray` stand-ins: a quit while a run is going here asks first, "Keep running" its default,
 * and quits only at "Quit and stop it"; with no run going, at the system's shutdown, or where
 * the runner does not say how many it holds, it never asks; a quit that goes on is held until
 * the runner's stop settles, then quits once, keep awake let go first; the system's shutdown is
 * held off the same way, and quits (`desktop-quit-settles.md`); a paired window hides at its close
 * and an unpaired one closes, as one does once a quit has begun; a second launch and the Dock
 * show it; and the tray says how many runs are going here, with Show and Quit
 * (`desktop-keep-awake.md`). That a hidden window leaves the app and its link online, and that
 * an unpaired one's close quits the real app, is the app's own end-to-end test's
 * (`test/app.e2e.mjs`).
 */
import { EventEmitter } from "node:events";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Each tray made, its menu as last set; whether one can be made; the quit's answer; the
 * switches Electron was started with.
 */
const electron = vi.hoisted(() => ({ trays: [] as { menu: unknown; tip: string }[],
                                     trayFails: false, answer: 0,
                                     switches: {} as Record<string, string> }));
const { trays } = electron;
vi.mock("electron", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  return {
    app: Object.assign(new Emitter(), {
      quit: vi.fn(),
      commandLine: { getSwitchValue: (name: string) => electron.switches[name] ?? "" },
    }),
    powerMonitor: new Emitter(),
    dialog: { showMessageBox: vi.fn(async () => ({ response: electron.answer })) },
    nativeImage: { createFromPath: () => ({ isEmpty: () => false }) },
    Menu: { buildFromTemplate: (items: unknown) => items },
    Tray: class {
      readonly made = { menu: null as unknown, tip: "" };
      constructor() {
        if (electron.trayFails) {
          throw new Error("no status notifier here");
        }
        electron.trays.push(this.made);
      }
      setToolTip(tip: string): void {
        this.made.tip = tip;
      }
      setContextMenu(menu: unknown): void {
        this.made.menu = menu;
      }
    },
  };
});

const { app, dialog, powerMonitor } = await import("electron");
const { quitAsk, runOn } = await import("../app/lifecycle.ts");

/** The one window: hidden, shown and focused as the test's records. */
class Window extends EventEmitter {
  visible = true;
  focused = 0;
  isDestroyed = () => false;
  isMinimized = () => false;
  restore(): void {}
  hide(): void {
    this.visible = false;
  }
  show(): void {
    this.visible = true;
  }
  focus(): void {
    this.focused += 1;
  }
}

class Pairing extends EventEmitter {
  paired = true;
}

/** How many runs are going here, the test's; and keep awake's hold. */
class Runs extends EventEmitter {
  live: number | null = 0;
}
class Awake extends EventEmitter {
  held = false;
  stops = 0;
  view(): { held: boolean } {
    return { held: this.held };
  }
  stop(): void {
    this.stops += 1;
  }
}

/** The runner's stop: each call counted, each settled when the test says. */
class Stop {
  calls = 0;
  settle: () => void = () => undefined;
  readonly stop = () => {
    this.calls += 1;
    return new Promise<void>((resolve) => {
      this.settle = resolve;
    });
  };
}

let window = new Window();
let pairing = new Pairing();
let runs = new Runs();
let awake = new Awake();
let stop = new Stop();
beforeEach(() => {
  (app as unknown as EventEmitter).removeAllListeners();
  (powerMonitor as unknown as EventEmitter).removeAllListeners();
  vi.mocked(app.quit).mockClear();
  vi.mocked(dialog.showMessageBox).mockClear();
  trays.length = 0;
  electron.trayFails = false;
  electron.answer = 0;
  electron.switches = {};
  window = new Window();
  pairing = new Pairing();
  runs = new Runs();
  awake = new Awake();
  stop = new Stop();
  runOn(window as never, pairing as never, runs as never, awake as never, stop.stop);
});

/** A quit asked of the app (Cmd-Q, the tray's Quit): whether it went on. */
async function quit(): Promise<boolean> {
  const event = { preventDefault: vi.fn() };
  (app as unknown as EventEmitter).emit("before-quit", event);
  await new Promise((resolve) => setImmediate(resolve));
  return event.preventDefault.mock.calls.length === 0;
}

/** The quit's last step (`will-quit`), all windows closed: whether it went on. */
async function willQuit(): Promise<boolean> {
  const event = { preventDefault: vi.fn() };
  (app as unknown as EventEmitter).emit("will-quit", event);
  await new Promise((resolve) => setImmediate(resolve));
  return event.preventDefault.mock.calls.length === 0;
}

/** `count` turns of the event loop, each a `setImmediate`. */
async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** The window's close (its button, Cmd-W): whether it closed. */
function close(): boolean {
  const event = { preventDefault: vi.fn() };
  window.emit("close", event);
  return event.preventDefault.mock.calls.length === 0;
}

describe("a quit", () => {
  it("with a run going asks first, and stays at its default, Keep running", async () => {
    runs.live = 1;
    expect(await quit()).toBe(false);
    expect(dialog.showMessageBox).toHaveBeenCalledWith({
      type: "warning", message: "A run is going on this computer.",
      detail: "If you quit, TinyAssets stops it here and it ends unfinished, marked as stopped " +
        "because TinyAssets quit. To let it finish, close the window instead: TinyAssets keeps " +
        "running without it.",
      buttons: ["Keep running", "Quit and stop it"], defaultId: 0, cancelId: 0 });
    expect(app.quit).not.toHaveBeenCalled();
    // A paired window still only hides: no quit has begun.
    expect(close()).toBe(false);
  });

  it("with runs going quits at Quit and stop them, closing the window", async () => {
    runs.live = 2;
    electron.answer = 1;
    expect(await quit()).toBe(false);
    expect(dialog.showMessageBox).toHaveBeenCalledWith(quitAsk(2));
    expect(quitAsk(2)).toMatchObject({ message: "2 runs are going on this computer.",
                                       detail: "If you quit, TinyAssets stops them here and " +
                                         "they end unfinished, marked as stopped because " +
                                         "TinyAssets quit. To let them finish, close the " +
                                         "window instead: TinyAssets keeps running without it.",
                                       buttons: ["Keep running", "Quit and stop them"] });
    expect(app.quit).toHaveBeenCalledTimes(1);
    // The quit it asked goes on, unasked, and the window closes for it.
    expect(await quit()).toBe(true);
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(close()).toBe(true);
  });

  it("asks once while its question is open", async () => {
    runs.live = 1;
    vi.mocked(dialog.showMessageBox).mockReturnValueOnce(new Promise(() => undefined));
    expect(await quit()).toBe(false);
    expect(await quit()).toBe(false);
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
  });

  it("with no run going never asks", async () => {
    expect(await quit()).toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it("never asks once the window is gone, so no app is left running without one", async () => {
    runs.live = 1;
    window.isDestroyed = () => true;
    expect(await quit()).toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it("never asks as the system shuts down or logs out, which it holds off and quits for",
     async () => {
    runs.live = 3;
    const event = { preventDefault: vi.fn() };
    (powerMonitor as unknown as EventEmitter).emit("shutdown", event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(app.quit).toHaveBeenCalledTimes(1);
    expect(await quit()).toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it("waits for the runner's stop, keep awake let go, then quits once", async () => {
    expect(await quit()).toBe(true);
    expect(await willQuit()).toBe(false);
    expect([stop.calls, awake.stops]).toEqual([1, 1]);
    // A second ask while it stops waits on the same stop.
    expect(await willQuit()).toBe(false);
    expect(stop.calls).toBe(1);
    expect(app.quit).not.toHaveBeenCalled();
    stop.settle();
    await turns(2);
    expect(app.quit).toHaveBeenCalledTimes(1);
    // The quit it asked goes on.
    expect(await willQuit()).toBe(true);
    expect(stop.calls).toBe(1);
  });

  it("asks the quit again only once its will-quit has returned, as Electron drops an " +
     "app.quit() its microtasks make before it lets go: a stop already settled included",
     async () => {
    (app as unknown as EventEmitter).removeAllListeners();
    runOn(new Window() as never, pairing as never, runs as never, awake as never,
          () => Promise.resolve());
    const event = { preventDefault: vi.fn() };
    (app as unknown as EventEmitter).emit("will-quit", event);
    // Electron's microtask checkpoint, still inside the `will-quit` it holds.
    for (let turn = 0; turn < 10; turn += 1) {
      await Promise.resolve();
    }
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(app.quit).not.toHaveBeenCalled();
    await turns(1);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it("quits once the runner's stop fails, saying so", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (app as unknown as EventEmitter).removeAllListeners();
    runOn(new Window() as never, pairing as never, runs as never, awake as never,
          () => Promise.reject(new Error("no exit")));
    expect(await willQuit()).toBe(false);
    await turns(1);
    expect(app.quit).toHaveBeenCalled();
    expect(said).toHaveBeenCalledWith("TinyAssets's runner did not stop cleanly",
                                      expect.any(Error));
    said.mockRestore();
  });

  it("never asks where the runner does not say how many runs it holds", async () => {
    runs.live = null;
    expect(await quit()).toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });
});

describe("the window", () => {
  it("hides at its close while paired, and closes once unpaired", () => {
    expect(close()).toBe(false);
    expect(window.visible).toBe(false);
    pairing.paired = false;
    expect(close()).toBe(true);
  });

  it("is shown and focused again by a second launch and by the Dock", () => {
    for (const event of ["second-instance", "activate"]) {
      window.hide();
      (app as unknown as EventEmitter).emit(event);
      expect(window.visible).toBe(true);
    }
    expect(window.focused).toBe(2);
  });
});

describe("the tray", () => {
  type Item = { label?: string; enabled?: boolean; type?: string; click?: () => void };
  const menu = () => trays[0]!.menu as Item[];

  it("says how many runs are going here, and whether it keeps this computer awake", () => {
    expect(trays[0]!.tip).toBe("TinyAssets");
    expect(menu().map((item) => item.label ?? item.type)).toEqual([
      "No run going here", "separator", "Show TinyAssets", "Quit TinyAssets"]);
    expect(menu()[0]!.enabled).toBe(false);
    runs.live = 1;
    awake.held = true;
    awake.emit("changed");
    expect(menu()[0]!.label).toBe("1 run going here · asking this computer to stay awake");
    runs.live = 2;
    awake.held = false;
    awake.emit("changed");
    expect(menu()[0]!.label).toBe("2 runs going here");
    runs.live = null;
    awake.emit("changed");
    expect(menu().map((item) => item.label)).toEqual(["Show TinyAssets", "Quit TinyAssets"]);
    pairing.paired = false;
    pairing.emit("changed");
    expect(menu()[0]!.label).toBe("This computer is not paired");
  });

  it("shows the window, and quits the app", () => {
    window.hide();
    menu().find((item) => item.label === "Show TinyAssets")!.click!();
    expect(window.visible).toBe(true);
    menu().find((item) => item.label === "Quit TinyAssets")!.click!();
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it("that cannot be made is said in the log, and the window still hides and shows", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (app as unknown as EventEmitter).removeAllListeners();
    electron.trayFails = true;
    const other = new Window();
    runOn(other as never, pairing as never, runs as never, awake as never, stop.stop);
    expect(said).toHaveBeenCalledWith("TinyAssets has no icon in the menu bar or tray here: " +
                                      "no status notifier here");
    other.emit("close", { preventDefault: () => undefined });
    other.hide();
    (app as unknown as EventEmitter).emit("second-instance");
    expect(other.visible).toBe(true);
    said.mockRestore();
  });

  it("is not made where Electron has no display, which is said in the log, and the window " +
     "still hides and shows", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (app as unknown as EventEmitter).removeAllListeners();
    trays.length = 0;
    electron.switches = { "ozone-platform": "headless" };
    const other = new Window();
    runOn(other as never, pairing as never, runs as never, awake as never, stop.stop);
    expect(trays).toEqual([]);
    expect(said).toHaveBeenCalledWith("TinyAssets has no icon in the menu bar or tray here: " +
                                      "Electron runs with no display here " +
                                      "(--ozone-platform=headless)");
    other.emit("close", { preventDefault: () => undefined });
    other.hide();
    (app as unknown as EventEmitter).emit("second-instance");
    expect(other.visible).toBe(true);
    said.mockRestore();
  });

  it("says in the log that it is made, and from which image", () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => undefined);
    (app as unknown as EventEmitter).removeAllListeners();
    runOn(new Window() as never, pairing as never, runs as never, awake as never, stop.stop);
    expect(said).toHaveBeenCalledWith(expect.stringMatching(
      /^the icon in the menu bar or tray is made, from \S*\/app\/tray\/trayTemplate\.png$/));
    said.mockRestore();
  });
});
