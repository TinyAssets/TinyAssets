/**
 * The folders of this computer the owner granted its runs (`docs/decisions/untangle-2026-11/
 * desktop-folders.md`; ADR-040 decision 8: "Other local folders are off until granted, and are
 * never synced or counted"): which may be granted, and which of those granted a run takes.
 * The window asks it as the owner picks one (`app/folders.ts`), against TinyAssets' own paths
 * on this computer as the app knows them, and each run asks it again as it starts (`run.ts`),
 * against its own; the app's hold every run's (`app/folders.ts` `appOwnPaths`), so the window
 * refuses at least what a run would leave out.
 *
 * A grant inside another grant is taken: it reaches nothing its outer grant does not, and a
 * run that swaps it for a link (writing the outer one) gains nothing, since each grant's rule
 * is the path its run checked, never resolved again (`confine.ts` `Reach.granted`), and the
 * next run's check leaves the link out.
 */
import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, relative } from "node:path";

import { served } from "../../sources/src/served.ts";

import { type DeviceLayout, engineReads } from "./layout.ts";

/** TinyAssets' own paths on this computer, as a grant is judged against them. */
export interface OwnPaths {
  /** The user's home folder, its real path: no grant is it or holds it. */
  readonly home: string;
  /**
   * TinyAssets' own folders, each a real path: a runner's (`runnerOwn`: its data folder, every
   * engine's sign-in, the runner's state and the app's own settings among it, its cache folder,
   * the engines' installs and the pinned Node's folder, which a run only reads), and in the
   * window the app's own files and the protected install. No grant is one, lies in one, or
   * holds one.
   */
  readonly kept: readonly string[];
}

/**
 * TinyAssets' own folders of the runner at `layout`, which no grant may be, lie in or hold: its
 * data folder (its runs' homes, its state, the engines installed there), its cache folder
 * (every agent's scratch), and with them each folder a tree is moved aside in to be removed
 * (`layout.homes`, `layout.scratch`; `core/fsafe.ts` `removeWithin`), and what every engine's
 * command reads (`layout.ts` `engineReads`). Each run judges its grants by these; the window by
 * these and the app's own (`app/folders.ts` `appOwnPaths`).
 */
export function runnerOwn(layout: DeviceLayout): string[] {
  return [layout.root, dirname(layout.scratch), ...engineReads(layout)];
}

/** Each path's real path where it is there, else as given. */
function real(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/** `kept` and `home` as a grant is judged against them, each by its real path. */
export function ownPaths(kept: readonly string[], home: string = homedir()): OwnPaths {
  return { home: real(home), kept: kept.map(real) };
}

/** Whether `inner` is `outer` or under it, both real paths. */
function within(inner: string, outer: string): boolean {
  const path = relative(outer, inner);
  return path === "" || (path !== ".." && !path.startsWith("../") && !isAbsolute(path));
}

/**
 * Why `folder` can't be granted to this computer's runs, in the window's words, or null where it
 * can: a folder there now, named by its own real path (a link would let a run reach wherever it
 * points at that run's start); not the user's home folder nor one holding it (it holds their
 * keys and the startup files their shell runs, on every system, wherever TinyAssets' data is);
 * none of TinyAssets' own folders, inside one, nor holding one (`OwnPaths.kept`); and its path
 * holding no character an engine's CLI splits its folders' argument at (`cli.folders.split`),
 * which that CLI would read as other folders, and refuse to start.
 */
export function grantRefused(folder: string, own: OwnPaths): string | null {
  let real: string;
  try {
    real = realpathSync.native(folder);
  } catch {
    return "It is not on this computer now.";
  }
  if (!statSync(real).isDirectory()) {
    return "It is not a folder.";
  }
  if (real !== folder) {
    return `It is a link to ${real}: grant that folder itself instead.`;
  }
  if (within(own.home, folder)) {
    return "It is your home folder, or holds it: grant a folder inside it instead.";
  }
  if (own.kept.some((kept) => within(folder, kept) || within(kept, folder))) {
    return "It holds TinyAssets' own files on this computer, which no run may change.";
  }
  for (const record of served().values()) {
    const split = "split" in record.cli.folders ? record.cli.folders.split : undefined;
    if (split !== undefined && folder.includes(split)) {
      return `Its path holds "${split}", which ${record.display_name} reads as a list of ` +
        "folders: rename it, or grant a folder inside it.";
    }
  }
  return null;
}

/**
 * The folders of `granted` a run starting now takes: each `grantRefused` lets through, against
 * `own`; any other is left out of that run and said in the runner's log.
 */
export function heldFolders(granted: readonly string[], own: OwnPaths): string[] {
  return granted.filter((folder) => {
    const refused = grantRefused(folder, own);
    if (refused !== null) {
      console.error(`a run here goes without the granted folder ${folder}: ${refused}`);
    }
    return refused === null;
  });
}
