// The packaged app's own binary (`app-main.c`), compiled by Apple's `clang` for the system's
// machine against the Electron framework the app carries, in place of Electron's main
// (`docs/decisions/untangle-2026-11/device-install-macos-signed.md` §8). `package.mjs` places
// it once packager has made the app, before `sign-app.mjs` signs it. It loads only `node:`
// modules and the repository's own code.
import { renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ARGUMENTS_REFUSED, MAC_MINIMUM, PRODUCT } from "./mac.mjs";
import { ARCH, compiled } from "./service.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** The source of the app's own binary. */
export const APP_MAIN = join(here, "app-main.c");

/** The compiler's definitions `app-main.c` reads: what it says of arguments. */
export function appMainDefines() {
  return [`-DTA_REFUSED=${JSON.stringify(ARGUMENTS_REFUSED)}`];
}

/**
 * The compiler's command for `system`, writing the binary at `out`, linked against the
 * `Electron Framework` in `frameworks` and found there at run time, as Electron's own main is
 * (`-rpath @executable_path/../Frameworks`, Electron's `BUILD.gn` `electron_app`).
 */
export function appMainArgv(system, frameworks, out) {
  return ["xcrun", "clang", "-x", "c", "-O2", "-Wall", "-Werror", "-arch", ARCH[system],
          `-mmacosx-version-min=${MAC_MINIMUM}`, ...appMainDefines(), "-F", frameworks,
          "-framework", "Electron Framework", "-Wl,-rpath,@executable_path/../Frameworks",
          "-o", out, APP_MAIN];
}

/** The app at `app`, packaged for `system`, given its own binary in place of Electron's. */
export function placeAppMain({ system, app }) {
  const contents = join(app, "Contents");
  const binary = join(contents, "MacOS", PRODUCT);
  const made = `${binary}.made`;
  compiled(appMainArgv(system, join(contents, "Frameworks"), made), "the app's own binary");
  renameSync(made, binary);
}
