/**
 * The folders of this computer the owner grants its runs (`docs/decisions/untangle-2026-11/
 * desktop-folders.md`; ADR-040 decision 8: the app "grants local folders one at a time";
 * "Other local folders are off until granted, and are never synced or counted"). Each is picked
 * in the system's own folder picker, one at a time, by the owner alone (`window.ts`): no agent
 * can add one. They are kept as each of the owner's settings here is (`setting.ts`), in the
 * app's own data, never among the synced files, so they are never synced or counted; none is
 * kept as no file. The runner the app hosts (`runner-host.ts`) and the protected install's
 * helper (`store.ts`) are handed them at each runner's open and at each change, and each run
 * takes those a run may take as it starts (`runner/folders.ts` `heldFolders`), read and written,
 * kept to them and its own paths (`runner/confine.ts`). A withdrawal holds from the next run: a
 * run going keeps what it started with. One the helper refuses (an older helper that knows no
 * such op) is said in its own words and stands off here (`refused`): none is in force, the
 * window says why once, and it lists the grants kept, each with its Withdraw.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import { app } from "electron";

import { grantedFolders } from "../../contract/src/device.ts";
import { systemOf } from "../install/system.ts";
import { grantRefused, type OwnPaths, ownPaths, runnerOwn } from "../runner/folders.ts";
import type { DeviceLayout } from "../runner/layout.ts";
import { type Read, Setting, type SettingView } from "./setting.ts";

/** Each folder granted, and why a run here would go without it now (null: it takes it). */
export interface GrantView {
  readonly folder: string;
  readonly said: string | null;
}

/** What the window shows of them: a setting's view, and each folder's state. */
export interface FoldersView extends SettingView<string[]> {
  readonly folders: readonly GrantView[];
}

/** What the window says of kept folders the keychain could not open. */
export const FORGOTTEN = "The folders granted on this computer could not be read, so they " +
  "were forgotten and no folder is granted. Grant them again.";

/** What the window says of kept folders that are not a list of folders. */
export const REFUSED = "The folders granted on this computer, as it kept them, are not a list " +
  "of folders, so no folder is granted now. Grant them again.";

/** What the window says of folders the protected install's helper refused, with its reason. */
export function helperRefused(said: string): string {
  return "The protected copy of TinyAssets on this computer refused the folders you granted " +
    `(${said}), so no run here takes them now. They are kept, and come back when TinyAssets ` +
    "next starts once the protected copy is updated.";
}

/**
 * The app's own files, which it runs unconfined. Packaged, its `.app`, whose
 * `Contents/Resources` Electron's resources are (`process.resourcesPath`): the app is packaged
 * for a Mac alone (`build/package.mjs`), and a packaged app on Linux is refused loudly, since
 * no packaging there decides its own files yet (Windows runs no agents yet, `runner/layout.ts`
 * `deviceSystem`). Unpackaged, the npm workspace
 * this file is in (the nearest folder above it whose `package.json` names `workspaces`, as npm
 * finds it): the app's sources, those of the workspaces it loads, and the hoisted
 * `node_modules`, the Electron it runs on among them.
 */
function appFiles(): string {
  if (app.isPackaged) {
    if (process.platform === "linux") {
      throw new Error("a packaged app on Linux has no own files decided: the app is packaged " +
                      "for a Mac alone (untangle/device-confine-linux)");
    }
    return dirname(dirname(process.resourcesPath));
  }
  for (let folder = import.meta.dirname; ; folder = dirname(folder)) {
    const manifest = join(folder, "package.json");
    if (existsSync(manifest)
        && "workspaces" in (JSON.parse(readFileSync(manifest, "utf8")) as object)) {
      return folder;
    }
    if (dirname(folder) === folder) {
      throw new Error(`no npm workspace holds the app at ${import.meta.dirname}`);
    }
  }
}

/**
 * Every runner's own paths on this computer, as the window judges a pick against them: the app's
 * runner's at `layout` (`runnerOwn`: its data and cache folders, its engines and its pinned
 * Node), the protected install (its engines and Node among it), and the app's own files
 * (`appFiles`).
 */
export function appOwnPaths(layout: DeviceLayout): OwnPaths {
  const install = systemOf();
  return ownPaths([...runnerOwn(layout), appFiles(),
                   ...install === null ? [] : [install.root]]);
}

/** Why a folder was not granted: the owner's pick refused, in the window's words. */
export class GrantRefused extends Error {
  override readonly name = "GrantRefused";
}

export class Folders extends Setting<string[]> {
  readonly #own: OwnPaths;

  private constructor(read: Read<string[]>, own: OwnPaths) {
    super(read);
    this.#own = own;
  }

  /**
   * The owner's grants kept at `file`, judged against TinyAssets' own paths on this computer
   * (`own`, `runner/folders.ts` `ownPaths`): none where none is kept, or none can be.
   */
  static async open(file: string, own: OwnPaths): Promise<Folders> {
    return new Folders(await Setting.read(file, grantedFolders,
                                          { forgotten: FORGOTTEN, refused: REFUSED }), own);
  }

  /**
   * The owner's grants kept, each withdrawable, with its own refusal where a run here would go
   * without it; while the setting stands off (`refused`), its one `said` says why none is in
   * force.
   */
  override view(): FoldersView {
    return { ...super.view(),
             folders: (this.chosen ?? []).map((folder) =>
               ({ folder, said: grantRefused(folder, this.#own) })) };
  }

  /**
   * `picked`, the folder the owner chose in the picker, granted by its real path, kept and
   * told; one a run here may not take (`grantRefused`) is refused, its words said, and nothing
   * changes. One already granted changes nothing. It joins the owner's grants kept, those a
   * helper's refusal stood off among them (`refused`).
   */
  async grant(picked: string): Promise<void> {
    let folder: string;
    try {
      folder = realpathSync.native(picked);
    } catch {
      throw new GrantRefused("It is not on this computer now.");
    }
    const refused = grantRefused(folder, this.#own);
    if (refused !== null) {
      throw new GrantRefused(refused);
    }
    const now = this.chosen ?? [];
    if (!now.includes(folder)) {
      await this.set([...now, folder]);
    }
  }

  /** `folder` withdrawn, kept and told: from the next run, no run here reaches it. */
  async withdraw(folder: string): Promise<void> {
    await this.set((this.chosen ?? []).filter((each) => each !== folder));
  }

  /**
   * The grants refused by the protected install's helper, `said` why in its words: said in
   * the window in `helperRefused`'s, and none here, so the helper is handed none.
   */
  refused(said: string): void {
    this.standOff(helperRefused(said));
  }
}
