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

export class Fence {
  readonly #paths: readonly string[];
  readonly #held: string;
  readonly #watchers = new Map<string, FSWatcher>();
  #altered: (() => void) | null;

  /** The files under `paths` as they stand now, held; `altered` told once they change. */
  constructor(paths: readonly string[], altered: () => void) {
    this.#paths = paths;
    this.#held = digests(paths);
    this.#altered = altered;
    this.#watch();
  }

  /**
   * Each fenced path watched where a change to it shows: a file, and a path not there yet, by
   * its folder (a watch on a file is on its inode, which a rename over it leaves blind); a
   * folder whole, recursively.
   */
  #watch(): void {
    for (const path of this.#paths) {
      const folder = statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
      for (const [at, recursive] of [[dirname(path), false], ...folder ? [[path, true]] : []] as
          [string, boolean][]) {
        if (this.#watchers.has(at) || statSync(at, { throwIfNoEntry: false }) === undefined) {
          continue;  // watched already, or not there: the check at the CLI's exit reads it
        }
        const watcher = watch(at, { recursive }, () => this.#check());
        watcher.on("error", () => this.#tell());
        this.#watchers.set(at, watcher);
      }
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
    // A fenced path made since is a change itself (`absent` to `dir`), so no folder made
    // after the start needs a watch of its own.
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
