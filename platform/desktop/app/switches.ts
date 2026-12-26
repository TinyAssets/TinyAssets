/**
 * The switches a packaged app does not start with: Chromium's, which open its pages to another
 * process over the DevTools protocol, on a port or on a pipe. Node's inspector switches
 * (`--inspect` and the rest, and the inspector by signal) are Electron's
 * `EnableNodeCliInspectArguments` fuse's, off in a packaged app (`build/mac.mjs` `FUSES`), but
 * no fuse covers these. Taken, any process of the user's could start the signed app with one
 * and drive its page, and through the preload's calls reach the protected install's helper,
 * which takes the app by its signature alone (`docs/decisions/untangle-2026-11/
 * device-install-macos-signed.md`). A run from this tree takes them: its tests drive it so.
 */
const DEBUGGING_SWITCHES = Object.freeze(["remote-debugging-port", "remote-debugging-pipe"]);

/**
 * Why the app does not start, packaged (`packaged`) with the switches `has` says it was given,
 * or null where it starts.
 */
export function refusedStart(packaged: boolean, has: (name: string) => boolean): string | null {
  const given = packaged ? DEBUGGING_SWITCHES.filter((name) => has(name)) : [];
  return given.length === 0 ? null
    : `TinyAssets does not start with ${given.map((name) => `--${name}`).join(" or ")}, ` +
      "which would let another process drive its window";
}
