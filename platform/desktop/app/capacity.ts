/**
 * The owner's "Runs at once" on this computer (`docs/decisions/untangle-2026-11/
 * device-capacity.md`): how many runs it takes at once, their own setting, off by default
 * (Fact 15), so its runner reports the platform's ceiling until they set one (`runsAtOnce`).
 * It is kept, read back, refused and said as each of the owner's settings here is
 * (`setting.ts`), held to its range (`runsAtOnce`), so the runner takes the ceiling while none
 * of the owner's is in force. The window sets it; the runner the app hosts (`runner-host.ts`)
 * and the protected install's helper (`store.ts`) are handed it at each runner's open and at
 * each change. One the helper refuses (an older helper that knows no such op among them) is
 * said in its own words (`helperRefused`) and stands off here (`refused`), so the window never
 * shows a limit its runner does not take.
 */
import { RUNS_CEILING } from "../../contract/src/control.ts";
import { runsAtOnce } from "../../contract/src/device.ts";
import { Setting, type SettingView } from "./setting.ts";

/** What the window shows of it: a setting's view, and the most it may be set to. */
export interface RunsAtOnceView extends SettingView<number> {
  /** The most it may be set to, the platform's ceiling. */
  readonly most: number;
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
    `(${said}), so this computer takes no limit of yours now. It is kept, and comes back when ` +
    "TinyAssets next starts once the protected copy is updated.";
}

export class RunsAtOnce extends Setting<number> {
  /** The owner's runs at once kept at `file`: off where none is kept, or none can be. */
  static async open(file: string): Promise<RunsAtOnce> {
    return new RunsAtOnce(await Setting.read(file, runsAtOnce,
                                             { forgotten: FORGOTTEN, refused: REFUSED }));
  }

  override view(): RunsAtOnceView {
    return { ...super.view(), most: RUNS_CEILING };
  }

  /**
   * The value in force refused by the protected install's helper, `said` why in its words:
   * said in the window in `helperRefused`'s, and off here, so the helper is handed off.
   */
  refused(said: string): void {
    this.standOff(helperRefused(said));
  }
}
