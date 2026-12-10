/**
 * The owner's "Runs at once" on this computer (`docs/decisions/untangle-2026-11/
 * device-capacity.md`): how many runs it takes at once, their own setting, off by default
 * (Fact 15), so its runner reports the platform's ceiling until they set one (`runsAtOnce`).
 * It is kept in the app's own data beside its sign-in and its device, by the same store
 * (`keychain.ts`), and read back at each start. The window sets it; the runner the app hosts
 * (`runner-host.ts`) and the protected install's helper (`store.ts`) are handed it at each
 * runner's open and at each change.
 *
 * A kept value the keychain cannot open (forgotten, as that store forgets any) or one off the
 * range (written by anything but this app) is refused, said in the window, and not sent: the
 * runner takes the ceiling until the owner sets one again, never a value clamped into one they
 * did not choose (Fact 8). One the protected install's helper refuses (`refused`, an older
 * helper that knows no such op among them) is said the same way and stands off here, so the
 * window never shows a limit its runner does not take. Where the keychain keeps nothing, the
 * setting lasts until the app quits, and the window says so.
 */
import { EventEmitter } from "node:events";

import { RUNS_CEILING } from "../../contract/src/control.ts";
import { runsAtOnce } from "../../contract/src/device.ts";
import { keychain, Kept } from "./keychain.ts";

/** What the window shows of it. */
export interface RunsAtOnceView {
  /** The owner's runs at once in force here; null, off: the platform's ceiling. */
  readonly value: number | null;
  /** The most it may be set to, the platform's ceiling. */
  readonly most: number;
  /** Whether the value in force is kept across a restart. */
  readonly kept: boolean;
  /** Why the value kept here was refused at the start, in words; else null. */
  readonly said: string | null;
}

/** What the window says of a kept value the keychain could not open. */
export const FORGOTTEN = "The runs at once kept on this computer could not be read, so it " +
  "was forgotten. Set it again.";

/** What the window says of a kept value off the range: never taken, never clamped. */
export const REFUSED = "The runs at once kept on this computer is not off or a whole number " +
  `from 1 to ${RUNS_CEILING}, so this computer takes no limit of yours now. Set it again.`;

/** What the window says of a value the protected install's helper refused, with its reason. */
export function helperRefused(said: string): string {
  return "The protected copy of TinyAssets on this computer refused your runs at once " +
    `(${said}), so this computer takes no limit of yours now. Set it again once it is updated.`;
}

export class RunsAtOnce extends EventEmitter<{ changed: [] }> {
  /** Its sealed file; null where this computer has no keychain the app can use. */
  readonly #file: Kept | null;
  #value: number | null;
  #kept: boolean;
  #said: string | null;

  private constructor(file: Kept | null, value: number | null, said: string | null) {
    super();
    this.#file = file;
    this.#value = value;
    this.#kept = file !== null;
    this.#said = said;
  }

  /** The owner's runs at once kept at `file`: off where none is kept, or none can be. */
  static async open(file: string): Promise<RunsAtOnce> {
    if (!await keychain()) {
      return new RunsAtOnce(null, null, null);
    }
    const kept = new Kept(file);
    const opened = await kept.open();
    if (opened.kind !== "kept") {
      return new RunsAtOnce(kept, null, opened.kind === "unreadable" ? FORGOTTEN : null);
    }
    try {
      return new RunsAtOnce(kept, runsAtOnce(JSON.parse(opened.secret)), null);
    } catch {
      return new RunsAtOnce(kept, null, REFUSED);
    }
  }

  /** The owner's runs at once in force here, which each runner is handed; null, off. */
  get value(): number | null {
    return this.#value;
  }

  view(): RunsAtOnceView {
    return { value: this.#value, most: RUNS_CEILING, kept: this.#kept, said: this.#said };
  }

  /**
   * The owner's runs at once set from the window: null for off, else held to the range
   * (`runsAtOnce`, which throws for any other, and nothing changes); kept, and said to each
   * runner (`changed`). Off is kept as no file, as a computer that never set one.
   */
  async set(value: unknown): Promise<void> {
    const capacity = runsAtOnce(value);
    if (this.#file === null) {
      this.#kept = false;
    } else if (capacity === null) {
      await this.#file.forget();
      this.#kept = true;
    } else {
      this.#kept = await this.#file.keep(JSON.stringify(capacity));
    }
    this.#value = capacity;
    this.#said = null;
    this.emit("changed");
  }

  /**
   * The value in force refused where it is taken (the protected install's helper, `said` its
   * reason): said in the window, and off here, so the window shows none of the owner's limit in
   * force, and each taker is told off (`changed`). The kept value stays the owner's, asked
   * again at the next start.
   */
  refused(said: string): void {
    this.#said = helperRefused(said);
    this.#value = null;
    this.emit("changed");
  }
}
