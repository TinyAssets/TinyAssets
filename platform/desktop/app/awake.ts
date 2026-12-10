/**
 * "Keep this computer awake" (`docs/decisions/untangle-2026-11/desktop-keep-awake.md`): the
 * owner's own setting on this computer, off by default (Fact 15), kept as each of their settings
 * here is (`setting.ts`). While it is on and a run is going here, the app asks the system not to
 * sleep on its own while idle (Electron's `powerSaveBlocker`, `prevent-app-suspension`: "Keeps
 * system active but allows screen to be turned off"), one hold however many runs; it lets go
 * once no run is going, once the owner turns it off, and at the quit (`stop`). Nothing is held
 * while no run is going, so an idle computer sleeps as it always does.
 *
 * It only asks: a lid closed, Sleep chosen, a low battery or a thermal emergency still sleep the
 * computer (Apple's `kIOPMAssertionTypePreventUserIdleSystemSleep`, logind's
 * `LidSwitchIgnoreInhibited`), and a Linux desktop with no session bus holds nothing and says
 * nothing. A run on a sleeping computer is `away`, and goes on at its wake (ADR-040 decision 7).
 *
 * How many runs are going here is read from whichever runs the runner (`LiveRuns`): the app's
 * own host (`runner-host.ts`), or the protected install's helper (`store.ts`). A runner that
 * exits holds no run, so its count is 0 then, and nothing stays held for it. An older helper that
 * does not say is never taken as 0 runs or as any: nothing is held for it, and the window says
 * why.
 */
import type { EventEmitter } from "node:events";

import { powerSaveBlocker } from "electron";

import { type Check, type Read, Setting, type SettingView } from "./setting.ts";

/**
 * How many runs are going on this computer now, from whichever runs its runner, each change
 * told (`changed`); null where that runner does not say.
 */
export interface LiveRuns extends EventEmitter<{ changed: [] }> {
  readonly live: number | null;
}

/** What the window shows of it: the setting, how many runs are going here, and the hold. */
export interface KeepAwakeView extends SettingView<true> {
  readonly live: number | null;
  /** Whether the app asks this computer not to sleep now. */
  readonly held: boolean;
}

/** What the window says of a kept setting the keychain could not open. */
export const FORGOTTEN = "Keep this computer awake, as this computer kept it, could not be " +
  "read, so it was forgotten and is off. Turn it on again.";

/** What the window says of a kept setting that is neither on nor off. */
export const REFUSED = "Keep this computer awake, as this computer kept it, is neither on nor " +
  "off, so it is off now. Turn it on again.";

/** On (true) or off (null), and nothing else. */
const onOrOff: Check<true> = (value) => {
  if (value === true || value === null) {
    return value;
  }
  throw new Error("keep this computer awake is on or off");
};

export class KeepAwake extends Setting<true> {
  readonly #runs: LiveRuns;
  /** The system's hold, while the app asks it; else null. */
  #blocker: number | null = null;
  /** Let go for good, at the quit. */
  #stopped = false;
  readonly #hold = () => this.#follow();
  readonly #told = () => {
    this.#follow();
    this.emit("changed");
  };

  private constructor(read: Read<true>, runs: LiveRuns) {
    super(read);
    this.#runs = runs;
    this.on("changed", this.#hold);
    runs.on("changed", this.#told);
    this.#follow();
  }

  /** The owner's setting kept at `file`, held while it is on and one of `runs` is going. */
  static async open(file: string, runs: LiveRuns): Promise<KeepAwake> {
    return new KeepAwake(await Setting.read(file, onOrOff,
                                            { forgotten: FORGOTTEN, refused: REFUSED }), runs);
  }

  override view(): KeepAwakeView {
    return { ...super.view(), live: this.#runs.live, held: this.#blocker !== null };
  }

  /** Let go for good, at the quit: the system's hold released, and no change followed. */
  stop(): void {
    this.#stopped = true;
    this.off("changed", this.#hold);
    this.#runs.off("changed", this.#told);
    this.#follow();
  }

  /** The system asked not to sleep while the setting is on and a run is going here, else not. */
  #follow(): void {
    const live = this.#runs.live;
    const wanted = !this.#stopped && this.value === true && live !== null && live > 0;
    if (wanted && this.#blocker === null) {
      this.#blocker = powerSaveBlocker.start("prevent-app-suspension");
    } else if (!wanted && this.#blocker !== null) {
      powerSaveBlocker.stop(this.#blocker);
      this.#blocker = null;
    }
  }
}
