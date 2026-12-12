/**
 * The device as a place the runner's core runs at (`sandbox/runner/core/layout.ts`;
 * `docs/decisions/untangle-2026-11/device-runner.md` §5, `device-shell.md`): every folder the
 * core reads and writes, under the user's own data folder for TinyAssets, as the user.
 *
 * - **The data folder by system**: macOS `~/Library/Application Support/TinyAssets` (Apple's
 *   "Application Support" for an app's own files), Linux `$XDG_DATA_HOME/tinyassets` or
 *   `~/.local/share/tinyassets` (the XDG Base Directory spec's data home). A Windows device is
 *   `untangle/device-windows`'s (its hook shells and its owner check by security descriptor):
 *   refused here, loudly, so no run starts on a layout its hooks cannot hold.
 * - **Its real path, once, at start** (`realpathSync.native`): `/var` and `/tmp` are links on
 *   macOS and the user may link their own folders, so every folder is named under the real
 *   root, and the core's `safeDirs("/", …)` finds no link on a path it makes; its refusal of a
 *   link stays the guard it is.
 * - **The rule owner is the user.** Every run is the user's own authority on the user's own
 *   computer (ADR-040 decision 3, condition 5); the agent, as the user, may edit its rule
 *   files here (decision 8), and the app says so. A run's hooks start the Node its starter
 *   names (`node`): the release's pinned one, which the app carries and the protected install
 *   runs on (`device-node.md`), never the app's own binary as Node. The record's hook specs are
 *   placed as a device places them (`place`; `device-hooks.md`).
 * - **Each engine's CLI** is the record's pinned package, installed under `engines/` in the
 *   layout every place shares (`engineBin`); one not installed fails its run loudly
 *   (`DeviceRun`), never a CLI found on the user's `PATH`.
 */
import { mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";

import type { Served } from "../../sources/src/served.ts";
import { engineBin, type Layout } from "../../sandbox/runner/core/layout.ts";

/** TinyAssets' own folder's name in the user's data folder, by system. */
const FOLDER = Object.freeze({ darwin: "TinyAssets", linux: "tinyassets" } as const);

/** The systems a device's runs run on now. */
export type DeviceSystem = keyof typeof FOLDER;

/** The system this runner runs on, or the refusal of one whose runs are not built yet. */
export function deviceSystem(platform: NodeJS.Platform = process.platform): DeviceSystem {
  if (platform === "darwin" || platform === "linux") {
    return platform;
  }
  throw new Error(`a ${platform} computer runs no agents yet (untangle/device-windows)`);
}

/**
 * The user's data folder for TinyAssets on `system`, from the user's home and environment as
 * the system's own convention names it (not yet made, nor its links resolved).
 */
export function dataFolder(system: DeviceSystem, env: Readonly<Record<string, string | undefined>>,
                           home: string = homedir()): string {
  if (system === "darwin") {
    return `${home}/Library/Application Support/${FOLDER.darwin}`;
  }
  // The spec: "If $XDG_DATA_HOME is either not set or empty", or not absolute, the default.
  const xdg = env["XDG_DATA_HOME"];
  const base = xdg !== undefined && xdg.startsWith("/") ? xdg : `${home}/.local/share`;
  return `${base}/${FOLDER.linux}`;
}

/** The device's layout, and where it installs each engine (`engines`). */
export interface DeviceLayout extends Layout {
  /** The real root every folder is under. */
  readonly root: string;
  /** Where each engine's CLI is installed (`engineBin`). */
  readonly engines: string;
}

/**
 * The layout under `folder`, made (0700, the user's alone) and its real path taken once, so
 * every folder the core makes is under a path with no link; its hooks run on `node`, the Node
 * the runner's starter names. Its engines are under it, or, for the protected install's runner,
 * under the install (`engines`, root-owned).
 */
export function deviceLayout(folder: string, node: string, engines_?: string): DeviceLayout {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const root = realpathSync.native(folder);
  const engines = engines_ ?? `${root}/engines`;
  return Object.freeze({
    root, engines,
    workspace: `${root}/workspace`, state: `${root}/state`, homes: `${root}/homes`,
    systems: `${root}/runs`, sync: `${root}/sync`,
    ruleOwner: process.getuid!(),
    bin: (record: Served) => engineBin(engines, record),
    hookProgram: (digest: string) => hookProgramAt(root, digest),
    place: "device" as const,
    node: Object.freeze([node]),
    doorsPort: 0,
  });
}

/**
 * The hook program of `digest` under the layout's `root`, which a run's hook files start: the
 * runner writes it from its own bytes and checks it by its digest before each start
 * (`DeviceRun`), and the program finds the runs' folder from its own path (`hook-entry.ts`).
 */
export function hookProgramAt(root: string, digest: string): string {
  return `${root}/bin/hooks-${digest}.cjs`;
}

/** The runs' folder of the layout whose hook program is at `program` (`hookProgramAt`). */
export function systemsOf(program: string): string {
  return `${dirname(dirname(program))}/runs`;
}

/**
 * The home an engine's run uses here (`device-runner.md` §2): an engine signed in by its
 * vendor keeps one home, the engine's own, so its sign-in (Claude Code's `.credentials.json`
 * under its config folder; Codex's file under `CODEX_HOME`) is there for every run; a run on a
 * key alone is its own, made fresh, so a key run reads no vendor sign-in. On macOS each home's
 * own keychain preferences name the System keychain its default and search list
 * (`homeKeychain`), so every CLI there keeps its sign-in in its own file, never a Keychain
 * item: nothing of TinyAssets touches a keychain item with `HOME` a home here, and writes only
 * that home's keychain preferences (`device-signin-macos-store.md`).
 */
export function engineHomeName(record: Served): string {
  return `engine-${record.id}`;
}
