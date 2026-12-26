/**
 * A packaged app takes no command-line argument of a caller's. Its own code reads none: no link
 * or protocol opens it, a second launch only shows the first (`lifecycle.ts`), and nothing
 * relaunches, updates or starts it at login with arguments. Finder, the Dock and `open` start
 * it with none on macOS, the one system it is packaged for (`build/package.mjs`); `-psn_…` was
 * older macOS's, before any the Electron it carries runs on. Chromium and Electron read
 * switches anywhere in them, and many hand the app to a caller's program:
 * `--remote-debugging-port` or `-pipe` its pages to a debugger, `--renderer-cmd-prefix` its
 * renderer's start, `--js-flags` its V8, and more. Any of these would let a process of the
 * user's drive the app, which the protected install's helper takes by its signature alone
 * (`docs/decisions/untangle-2026-11/device-install-macos-signed.md` §8). So it refuses any
 * argument, not a list of bad ones. Node's inspector and a start as Node are the fuses'
 * (`build/mac.mjs` `FUSES`). Only the main process runs this: Chromium's own children
 * (`--type=…`) run the helper apps' code, which never loads `main.ts`. A run from this tree
 * takes arguments, since its tests drive it so.
 */

/** Why the app does not start, packaged (`packaged`) and given `args`, or null where it does. */
export function refusedStart(packaged: boolean, args: readonly string[]): string | null {
  return !packaged || args.length === 0 ? null
    : `TinyAssets takes no command-line arguments, so it does not start with ${
      JSON.stringify(args)}`;
}
