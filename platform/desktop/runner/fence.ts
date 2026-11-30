/**
 * The fence on a run's rule files at a device (`device-hooks.md` §3): every value the decide
 * hook reads is in the CLI's own arguments or memory, but the agent's own hooks' lists (read by
 * the dispatcher at each event), pi's extensions, the hook program, and the files in the
 * engine's home its CLI loads hooks, skills or settings from (the record's `fence`) are files
 * the agent, as the user, could change. So before the CLI starts, what stands at each fenced
 * path is held (each file's hash, each folder's being there); then they are watched, and at
 * any change read again; a change from what the CLI started with calls `altered` once, and
 * the run is stopped and refused (`rules_altered`).
 */
import { createHash } from "node:crypto";
import {
  type FSWatcher, lstatSync, readdirSync, readFileSync, statSync, watch,
} from "node:fs";
import { dirname, join } from "node:path";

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

/** How a folder is watched: `fs.watch`'s shape, each change calling `listener`. */
export type Watch = (folder: string, listener: () => void) => FSWatcher;

export class Fence {
  readonly #paths: readonly string[];
  readonly #held: string;
  readonly #watchers = new Map<string, FSWatcher>();
  #altered: (() => void) | null;

  readonly #watchOf: Watch;

  /**
   * The files under `paths` as they stand now, held; `altered` told once they change. Each
   * watch is added by `watchOf` (the runtime's `fs.watch`), and one that cannot be added
   * throws here, so no run starts with a folder unwatched.
   */
  constructor(paths: readonly string[], altered: () => void, watchOf: Watch = watch) {
    this.#paths = paths;
    this.#held = digests(paths);
    this.#altered = altered;
    this.#watchOf = watchOf;
    this.#watch();
  }

  /**
   * Each fenced path watched where a change to it shows, every watch its own folder's, never
   * recursive: a file, and a path not there yet, by its folder (a watch on a file is on its
   * inode, which a rename over it leaves blind); a folder by itself and each folder under it.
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
    for (const path of this.#paths) {
      if (statSync(dirname(path), { throwIfNoEntry: false })?.isDirectory() === true) {
        folders.add(dirname(path));
      }
      if (lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true) {
        under(path);
      }
    }
    try {
      for (const folder of folders) {
        if (!this.#watchers.has(folder)) {
          const watcher = this.#watchOf(folder, () => this.#check());
          watcher.on("error", () => this.#tell());
          this.#watchers.set(folder, watcher);
        }
      }
    } catch (error) {
      this.close();  // the watches added before it let go: none outlives the refused start
      throw error;
    }
  }

  /** Whether the files stand as held now (the last check, at the CLI's exit). */
  held(): boolean {
    this.#check();
    return this.#altered !== null;
  }

  close(): void {
    for (const watcher of this.#watchers.values()) {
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
    }
  }

  #tell(): void {
    const altered = this.#altered;
    this.#altered = null;
    altered?.();
  }
}
