/**
 * The folders of this computer the owner granted its runs (`docs/decisions/untangle-2026-11/
 * desktop-folders.md`; ADR-040 decision 8: "Other local folders are off until granted, and are
 * never synced or counted"): which may be granted, and which of those granted a run takes.
 * The window asks it as the owner picks one (`app/folders.ts`), and each run asks it again as
 * it starts (`run.ts`), each against the same data folder, so the two never disagree.
 */
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative } from "node:path";

import { served } from "../../sources/src/served.ts";

/** Whether `inner` is `outer` or under it, both real paths. */
function within(inner: string, outer: string): boolean {
  const path = relative(outer, inner);
  return path === "" || (path !== ".." && !path.startsWith("../") && !isAbsolute(path));
}

/**
 * Why `folder` can't be granted to this computer's runs, in the window's words, or null where it
 * can: a folder there now, named by its own real path (a link would let a run reach wherever it
 * points at that run's start, `confine.ts` `real`), and neither TinyAssets' own data folder at
 * `root` (a real path), inside it, nor holding it: there are every engine's sign-in, the
 * runner's state and the app's own settings, which no run reaches (`confine.ts` `runReach`);
 * and its path holds no character an engine's CLI splits its folders' argument at
 * (`cli.folders.split`), which that CLI would read as other folders, and refuse to start.
 */
export function grantRefused(folder: string, root: string): string | null {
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
  if (within(folder, root) || within(root, folder)) {
    return "It holds TinyAssets' own files on this computer, which no run reaches.";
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
 * the data folder at `root`; any other is left out of that run and said in the runner's log.
 */
export function heldFolders(granted: readonly string[], root: string): string[] {
  return granted.filter((folder) => {
    const refused = grantRefused(folder, root);
    if (refused !== null) {
      console.error(`a run here goes without the granted folder ${folder}: ${refused}`);
    }
    return refused === null;
  });
}
