/**
 * One of the owner's settings on this computer, kept in the app's own data beside its sign-in
 * and its device, by the same store (`keychain.ts` `Kept`), and read back at each start: "Runs
 * at once" (`capacity.ts`), "Keep this computer awake" (`awake.ts`) and the folders granted
 * (`folders.ts`). Each is the owner's own, off by default (Fact 15), and off is kept as no
 * file, as a computer that never set one. A value is checked by the setting's own function,
 * which throws for any value it does not take and gives null for off, so a value is never
 * clamped into one the owner did not choose.
 *
 * A kept value the keychain cannot open (forgotten, as that store forgets any) or one the check
 * refuses (written by anything but this app) is said in the window, in the setting's own words,
 * and stands off until the owner sets it again (Fact 8). Where the keychain keeps nothing, the
 * setting lasts until the app quits, and the window says so (`kept`). Each change is told
 * (`changed`), to the window and to whatever takes the setting. One refused where it is taken
 * stands off there (`standOff`) and stays the owner's, kept, for the next start and change.
 */
import { EventEmitter } from "node:events";

import { keychain, Kept } from "./keychain.ts";

/** A setting's check: the value it takes, null for off; it throws for any other. */
export type Check<T> = (value: unknown) => T | null;

/** What the window says of a kept value that could not be read, or was refused. */
export interface SettingWords {
  readonly forgotten: string;
  readonly refused: string;
}

/** What the window shows of a setting. */
export interface SettingView<T> {
  /** The value in force here; null, off. */
  readonly value: T | null;
  /** Whether the value in force is kept across a restart. */
  readonly kept: boolean;
  /** Why the value kept here, or the value in force, was refused, in words; else null. */
  readonly said: string | null;
}

/** A setting as its file was read at the start. */
export interface Read<T> {
  /** Its sealed file; null where this computer has no keychain the app can use. */
  readonly file: Kept | null;
  readonly check: Check<T>;
  readonly value: T | null;
  readonly said: string | null;
}

export class Setting<T> extends EventEmitter<{ changed: [] }> {
  readonly #file: Kept | null;
  readonly #check: Check<T>;
  #value: T | null;
  #chosen: T | null;
  #kept: boolean;
  #said: string | null;

  protected constructor(read: Read<T>) {
    super();
    this.#file = read.file;
    this.#check = read.check;
    this.#value = read.value;
    this.#chosen = read.value;
    this.#kept = read.file !== null;
    this.#said = read.said;
  }

  /** The setting kept at `file`, held to `check`: off where none is kept, or none can be. */
  protected static async read<T>(file: string, check: Check<T>, words: SettingWords):
      Promise<Read<T>> {
    if (!await keychain()) {
      return { file: null, check, value: null, said: null };
    }
    const kept = new Kept(file);
    const opened = await kept.open();
    if (opened.kind !== "kept") {
      return { file: kept, check, value: null,
               said: opened.kind === "unreadable" ? words.forgotten : null };
    }
    try {
      return { file: kept, check, value: check(JSON.parse(opened.secret)), said: null };
    } catch {
      return { file: kept, check, value: null, said: words.refused };
    }
  }

  /** The value in force here, which each taker is handed; null, off. */
  get value(): T | null {
    return this.#value;
  }

  /**
   * The owner's value, as last set or read back: the value in force, unless it stands off here
   * (`standOff`), when it stays the owner's, so a change builds on it.
   */
  protected get chosen(): T | null {
    return this.#chosen;
  }

  view(): SettingView<T> {
    return { value: this.#value, kept: this.#kept, said: this.#said };
  }

  /**
   * The owner's value set from the window, held to the check (which throws for any other, and
   * nothing changes); kept, and told (`changed`). Off is kept as no file.
   */
  async set(value: unknown): Promise<void> {
    const checked = this.#check(value);
    if (this.#file === null) {
      this.#kept = false;
    } else if (checked === null) {
      await this.#file.forget();
      this.#kept = true;
    } else {
      this.#kept = await this.#file.keep(JSON.stringify(checked));
    }
    this.#value = checked;
    this.#chosen = checked;
    this.#said = null;
    this.emit("changed");
  }

  /**
   * The value in force set off here, `said` why in words (a setting refused where it is taken:
   * `capacity.ts` and `folders.ts` `refused`, by an older protected install's helper): said in
   * the window, so it shows none of it in force, and each taker is told off (`changed`). The
   * kept value stays the owner's (`chosen`), read again at the next start.
   */
  protected standOff(said: string): void {
    this.#said = said;
    this.#value = null;
    this.emit("changed");
  }
}
