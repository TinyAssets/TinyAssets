/**
 * A runner's stop (`docs/decisions/untangle-2026-11/desktop-quit-settles.md`): its host asks it
 * by a `stop` message on the channel it already has (the app's utility process's port, the
 * helper's pipe), never a signal, and bounds it (`END_MS`); the runner ends its runs
 * (`DeviceRunner.stop`), then exits (`exitStopped`), as it does at a SIGTERM. Apart from
 * `device.ts`, which the app's main process cannot load unbundled (its sandbox runner's imports),
 * so both hosts and both runner entries read it here.
 */
import type { DeviceRunner } from "./device.ts";

/**
 * How long a runner asked to stop has, from its host's ask to its exit, before its host sends it
 * SIGKILL (`app/runner-host.ts`, `helper/helper.ts`): each run's end waits on its CLI's stop (up
 * to `KILL_GRACE_MS`), its sessions' staging and its sync out. A runner offline at a quit never
 * posts its runs' ends, so only this ends it; a run whose first post after the quit went out
 * (its `QUIT_FRAME`) is settled for the quit all the same.
 */
export const END_MS = 10_000;

/**
 * This process's end at its host's `stop` or a SIGTERM (the system's, at a logout or a
 * shutdown), as the app's runner (`main.ts`) and the helper's (`helped.ts`) take either:
 * `runner`'s runs ended (`stop`), then its exit; at once while none is open, which holds no run.
 */
export function exitStopped(runner: DeviceRunner | null): void {
  void (runner?.stop() ?? Promise.resolve()).then(() => process.exit(0), (error: unknown) => {
    console.error("this computer's runner did not stop cleanly", error);
    process.exit(1);
  });
}
