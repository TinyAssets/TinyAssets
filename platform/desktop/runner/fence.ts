/**
 * The fence on a run's rule files at a device (`device-hooks.md` §3): every value the decide
 * hook reads is in the CLI's own arguments or memory, but the agent's own hooks' lists (read by
 * the dispatcher at each event), pi's extensions, the hook program, and the files in the
 * engine's home its CLI loads hooks, skills or settings from (the record's `fence`) are files
 * the agent, as the user, could change. So before the CLI starts, what stands at each fenced
 * path is held (each file's hash, each folder's being there); then they are watched, and at
 * any change read again; a change from what the CLI started with calls `altered` once, and
 * the run is stopped and refused (`rules_altered`). Some files change in the run's ordinary
 * course, as its sign-in's do at a token's refresh (`Recheck`): a change to them is judged
 * again (`holds`), and only one that no longer holds calls `altered`.
 */
import { createHash } from "node:crypto";
import {
  type FSWatcher, lstatSync, readdirSync, readFileSync, statSync, watch,
} from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * What stands at each of `paths`, in order: `absent`, a folder's own mark (`dir`) and each
 * entry under it the same way, or a file's bytes' SHA-256; so making a path, or a folder
 * under a fenced one, is a change as a file's new bytes are.
 */
function digests(paths: readonly string[]): string {
  const found: [string, string][] = [];
  const add = (path: string) => {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat === undefined) {
      found.push([path, "absent"]);
      return;
    }
    if (stat.isDirectory()) {
      found.push([path, "dir"]);
      for (const name of readdirSync(path).sort()) {
        add(join(path, name));
      }
      return;
    }
    let bytes: Buffer | null = null;
    try {
      bytes = stat.isFile() ? readFileSync(path) : null;
    } catch {
      bytes = null;
    }
    found.push([path, bytes === null ? `other:${stat.mode}` : createHash("sha256")
      .update(bytes).digest("hex")]);
  };
  for (const path of paths) {
    add(path);
  }
  return JSON.stringify(found);
}

/**
 * How a folder is watched: `fs.watch`'s shape, each change calling `listener` with its kind
 * and the name it names, the folder's own when the folder itself is removed or renamed.
 */
export type Watch = (folder: string,
                     listener: (event?: string, name?: string | Buffer | null) => void) =>
  FSWatcher;

/**
 * Files whose change is judged again rather than refused at once: `holds` asked after each
 * change to them, and the run stopped only when it answers no, or throws.
 */
export interface Recheck {
  readonly paths: readonly string[];
  readonly holds: () => Promise<boolean>;
  /**
   * Who is signed in, read at once at each change seen (no process run): a change from who
   * was at the start stops the run at that change, before any judgement, so a switch away
   * and back between two judgements is never let pass.
   */
  readonly who?: () => string;
}

/** A folder's own device and inode, or none when no folder stands there. */
function folderId(folder: string): string {
  const stat = statSync(folder, { throwIfNoEntry: false, bigint: true });
  return stat?.isDirectory() === true ? `${stat.dev}:${stat.ino}` : "";
}

/** The nearest folder at or above `path`'s own folder that stands now, to watch it from. */
function standing(path: string): string {
  let folder = dirname(path);
  while (statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true
         && dirname(folder) !== folder) {
    folder = dirname(folder);
  }
  return folder;
}

export class Fence {
  readonly #paths: readonly string[];
  readonly #held: string;
  /** Each watch by its folder, with the folder's own device and inode when it was added. */
  readonly #watchers = new Map<string, { watcher: FSWatcher; id: string }>();
  #altered: (() => void) | null;

  readonly #watchOf: Watch;
  readonly #recheck: Recheck | null;
  #rechecked: string;
  readonly #who: string | null;
  #judging: Promise<void> | null = null;
  #again = false;

  /**
   * The files under `paths` as they stand now, held; `altered` told once they change. Each
   * watch is added by `watchOf` (the runtime's `fs.watch`), and one that cannot be added
   * throws here, so no run starts with a folder unwatched. `recheck`'s files are watched the
   * same way, each change to them judged again.
   */
  constructor(paths: readonly string[], altered: () => void, watchOf: Watch = watch,
              recheck: Recheck | null = null) {
    this.#paths = paths;
    this.#held = digests(paths);
    this.#altered = altered;
    this.#watchOf = watchOf;
    this.#recheck = recheck;
    this.#rechecked = digests(recheck?.paths ?? []);
    this.#who = recheck?.who?.() ?? null;
    this.#watch();
  }

  /**
   * Each fenced path watched where a change to it shows, every watch its own folder's, never
   * recursive: a file, and a path not there yet, by its folder (a watch on a file is on its
   * inode, which a rename over it leaves blind); a folder by itself and each folder under it.
   * A path whose folder isn't there yet is watched from the nearest folder above it that is,
   * and each change watches again, so a folder made there since is watched in its turn.
   * A recursive watch adds its folders' watches where no failure of one is its own, so one
   * past the system's limit could go unwatched in silence; here each fails loudly, a throw
   * or its `error`, which stops the run.
   */
  #watch(): void {
    const folders = new Set<string>();
    const under = (folder: string) => {
      folders.add(folder);
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          under(join(folder, entry.name));
        }
      }
    };
    for (const path of [...this.#paths, ...this.#recheck?.paths ?? []]) {
      folders.add(standing(path));
      if (lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true) {
        under(path);
      }
    }
    try {
      for (const folder of folders) {
        if (!this.#watchers.has(folder)) {
          const id = folderId(folder);
          const watcher = this.#watchOf(folder, (event, name) =>
            this.#changed(event === "rename" && String(name) === basename(folder) ? folder : null));
          watcher.on("error", () => this.#tell());
          this.#watchers.set(folder, { watcher, id });
        }
      }
    } catch (error) {
      this.close();  // the watches added before it let go: none outlives the refused start
      throw error;
    }
  }

  /** A change seen: the folders made since watched, then the files read again. */
  #changed(self: string | null = null): void {
    if (this.#altered === null) {
      return;
    }
    // A watch whose folder is gone, or stands again as another (removed and made again, or
    // renamed over), is dead: let go, so what stands there now is watched afresh. A folder made
    // again may take the same inode number, so a watch told of its own folder's removal or
    // rename (`self`) is let go too.
    for (const [folder, { watcher, id }] of this.#watchers) {
      if (folder === self || folderId(folder) !== id) {
        watcher.close();
        this.#watchers.delete(folder);
      }
    }
    try {
      this.#watch();
    } catch {
      this.#tell();  // a folder made since that can't be watched stops the run
      return;
    }
    this.#check();
  }

  /**
   * Whether the files, and who is signed in, stand as held now, read at once with no event
   * awaited (a change whose event is still on its way counts): at a start, right before the
   * spawn.
   */
  now(): boolean {
    this.#check();
    return this.#altered !== null;
  }

  /** Whether the files stand as held now (the last check, at the CLI's exit). */
  async held(): Promise<boolean> {
    this.#check();
    await this.#judging;
    return this.#altered !== null;
  }

  close(): void {
    for (const { watcher } of this.#watchers.values()) {
      watcher.close();
    }
    this.#watchers.clear();
  }

  #check(): void {
    if (this.#altered === null) {
      return;
    }
    // A fenced path or folder made since is a change itself (`absent` or a new `dir`), so no
    // folder made after the start needs a watch of its own.
    if (digests(this.#paths) !== this.#held) {
      this.#tell();
      return;
    }
    let who: string | null = null;
    try {
      who = this.#recheck?.who?.() ?? null;
    } catch {
      who = null;
    }
    if (who !== this.#who) {
      this.#tell();  // another sign-in, even for a moment: no judgement can undo it
      return;
    }
    if (this.#recheck !== null && digests(this.#recheck.paths) !== this.#rechecked) {
      if (this.#judging !== null) {
        this.#again = true;
      } else {
        this.#judging = this.#judge().finally(() => { this.#judging = null; });
      }
    }
  }

  /** `recheck`'s files judged again, one judgement at a time, a change during it judged next. */
  async #judge(): Promise<void> {
    do {
      this.#again = false;
      const now = digests(this.#recheck!.paths);
      let holds = false;
      try {
        holds = await this.#recheck!.holds();
      } catch {
        holds = false;
      }
      if (!holds) {
        this.#tell();
        return;
      }
      this.#rechecked = now;
    } while (this.#again && this.#altered !== null);
  }

  #tell(): void {
    const altered = this.#altered;
    this.#altered = null;
    altered?.();
  }
}
