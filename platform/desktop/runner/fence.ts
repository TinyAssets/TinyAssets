/**
 * The fence on a run's rule files at a device (`device-hooks.md` §3): every value the decide
 * hook reads is in the CLI's own arguments or memory, but the agent's own hooks' lists (read by
 * the dispatcher at each event), pi's extensions, the hook program, and the files in the
 * engine's home its CLI loads hooks, skills or settings from (the record's `fence`) are files
 * the agent, as the user, could change. So before the CLI starts, each file under the fenced paths is hashed;
 * then they are watched, and at any change hashed again; a change from what the CLI started
 * with calls `altered` once, and the run is stopped and refused (`rules_altered`).
 */
import { createHash } from "node:crypto";
import { type FSWatcher, readFileSync, statSync, watch } from "node:fs";
import { dirname } from "node:path";

import { sortedWalk } from "../../sandbox/runner/core/session.ts";

/** Each file under `paths` (a folder whole, or one file), by path, its bytes' SHA-256. */
function digests(paths: readonly string[]): string {
  const found: [string, string][] = [];
  for (const path of paths) {
    const stat = statSync(path, { throwIfNoEntry: false });
    const files = stat === undefined ? [] : stat.isDirectory()
      ? [...sortedWalk(path)].map((rel) => `${path}/${rel}`) : [path];
    for (const file of files) {
      let bytes: Buffer | null = null;
      try {
        bytes = readFileSync(file);
      } catch {
        bytes = null;
      }
      found.push([file, bytes === null ? "gone" : createHash("sha256").update(bytes)
        .digest("hex")]);
    }
  }
  return JSON.stringify(found);
}

export class Fence {
  readonly #paths: readonly string[];
  readonly #held: string;
  readonly #watchers: FSWatcher[] = [];
  #altered: (() => void) | null;

  /** The files under `paths` as they stand now, held; `altered` told once they change. */
  constructor(paths: readonly string[], altered: () => void) {
    this.#paths = paths;
    this.#held = digests(paths);
    this.#altered = altered;
    // A path not there yet is watched by its folder, so its making is a change too.
    for (const path of paths) {
      const stat = statSync(path, { throwIfNoEntry: false });
      const at = stat === undefined ? dirname(path) : path;
      if (statSync(at, { throwIfNoEntry: false }) === undefined) {
        continue;  // neither there: the last check, at the CLI's exit, still reads it
      }
      const watcher = watch(at, { recursive: stat?.isDirectory() === true },
                            () => this.#check());
      watcher.on("error", () => this.#tell());
      this.#watchers.push(watcher);
    }
  }

  /** Whether the files stand as held now (the last check, at the CLI's exit). */
  held(): boolean {
    this.#check();
    return this.#altered !== null;
  }

  close(): void {
    for (const watcher of this.#watchers) {
      watcher.close();
    }
    this.#watchers.length = 0;
  }

  #check(): void {
    if (this.#altered !== null && digests(this.#paths) !== this.#held) {
      this.#tell();
    }
  }

  #tell(): void {
    const altered = this.#altered;
    this.#altered = null;
    altered?.();
  }
}
