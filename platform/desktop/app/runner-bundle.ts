/**
 * Where the device runner's bundle is, from the app's root (the folder that holds `app/`): the
 * app's main process starts it from there (`main.ts`), `build/runner.mjs` writes it there for a
 * run from this tree, and `build/app.mjs` stages it there for a packaged app.
 */
export const RUNNER_BUNDLE = "out/device-runner.mjs";
