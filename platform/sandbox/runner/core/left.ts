/**
 * The sync's one rule for a change it makes where a run writes (`sync.ts`, `project.ts`): the
 * workspace, and a session home, which a run's engine writes and, at a device, is the runner's
 * own user's. A removal or a write its user is refused (`refusal`: a run made a folder of it
 * read-only, as Go's module cache does, or it is another user's or flagged immutable) leaves
 * what is there as it is, no mode changed (a run's process may still swap a folder of it for a
 * link, so nothing is walked to free it, nor made writable: `fsafe.ts` `remove`), its error
 * logged, and the path it was applying named once (`Unmade`); the sync goes on. Any other error
 * is thrown. The sync's other changes are of its own `in/<run>` and `out/<run>`
 * (`layout.sync`) and state (`layout.state`), which no run reaches: a device's run writes only
 * its workspace, home and scratch (`confine.ts` `runReach`), and the sandbox's are the sync
 * agent's own home and root's.
 */
import { remove, removeEmpty } from "./fsafe";

/** The paths a sync's report lists of each kind, at most: past them it counts them. */
export const LISTED = 100;

/**
 * What a sync could not change here, by the path it was applying, each the first `LISTED`, and
 * how many: what it could not remove (a folder or a file the owner's files no longer hold, one
 * standing where theirs is, or a session's copy to let go), and what it could not write (the
 * owner's file or folder, the sync-ignore's defaults, or a skill's link).
 */
export interface Unmade {
  readonly unremoved: readonly string[];
  readonly unremoved_count: number;
  readonly unwritten: readonly string[];
  readonly unwritten_count: number;
}

/** What a removal's or a write's user is refused by: a folder it may not write, or a flag. */
const REFUSALS: readonly string[] = ["EACCES", "EPERM"];

/**
 * Whether `error` is a system call's refusal of its user (`REFUSALS`), never a door's code. The
 * runners' Node 22 (`desktop/install/runtime.ts`, `sandbox/template/image.ts`) reports EPERM on
 * a file's removal as ENOTDIR from `scandir`: its `rmSync` takes a file whose unlink is refused
 * EPERM for a folder, whose rmdir the kernel refuses EPERM too, then reads it as one
 * (`lib/internal/fs/rimraf.js`).
 */
export function refusal(error: unknown): boolean {
  const { code, syscall } = error as NodeJS.ErrnoException;
  return syscall !== undefined
    && (REFUSALS.includes(code ?? "") || (code === "ENOTDIR" && syscall === "scandir"));
}

/** The paths of one kind a sync's user was refused, each named once. */
class Named {
  readonly paths: string[] = [];
  count = 0;
  /** The path last named: a path's refusals come together, in the one change applying it. */
  #last: string | null = null;

  constructor(readonly what: string) {}

  /** `path` named for `error` where it is its user's refusal (`refusal`); any other thrown. */
  name(path: string, error: unknown): void {
    if (!refusal(error)) {
      throw error;
    }
    if (this.#last !== path) {
      this.#last = path;
      this.count += 1;
      if (this.paths.length < LISTED) {
        this.paths.push(path);
      }
      console.error(`${path} could not be ${this.what} here: ${String(error)}`);
    }
  }
}

/** The rule (the module's note), for one sync's changes, and what they left (`report`). */
export class Left {
  readonly #unremoved = new Named("removed");
  readonly #unwritten = new Named("written");

  /** `at`, under the owner's `path`, removed whole (`remove`): whether it went. */
  remove(path: string, at: string | Buffer): boolean {
    try {
      remove(at);
      return true;
    } catch (error) {
      this.#unremoved.name(path, error);
      return false;
    }
  }

  /** `at`, under the owner's `path`, removed while it holds nothing (`removeEmpty`). */
  empty(path: string, at: string): boolean {
    try {
      return removeEmpty(at);
    } catch (error) {
      this.#unremoved.name(path, error);
      return false;
    }
  }

  /**
   * A write applying `path` here that threw `error`: named where it is its user's refusal, the
   * caller leaving what is there; thrown otherwise.
   */
  unwritten(path: string, error: unknown): void {
    this.#unwritten.name(path, error);
  }

  report(): Unmade {
    return { unremoved: [...this.#unremoved.paths], unremoved_count: this.#unremoved.count,
             unwritten: [...this.#unwritten.paths], unwritten_count: this.#unwritten.count };
  }
}
