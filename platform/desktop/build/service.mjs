// The protected install's service bundle (`system.ts` `SERVICE.bundle`), built unsigned on a Mac
// (`docs/decisions/untangle-2026-11/device-install-macos-signed.md`; `install/system.ts`
// `SERVICE`): a GUI-less app holding the helper's daemon's plist, which `SMAppService`
// registers from it (`serviceDaemon`), and its one tool (`service.m`), compiled by Apple's
// `clang` for the system's machine with the install's paths built in. `package.mjs` puts it
// beside the app, and `sign-app.mjs` signs both. It loads only `node:` modules and the
// repository's own code.
//
//   node desktop/build/service.mjs --version <n> --system darwin-arm64|darwin-x64 --out <dir>
//
// writes `<dir>/<SERVICE.bundle>`.
import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { PROVEN } from "../install/proof.ts";
import { APP_SYSTEMS } from "../install/release.ts";
import {
  DAEMON_LABEL, SERVICE, SERVICE_TOOL, serviceDaemon, SYSTEMS,
} from "../install/system.ts";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * The oldest macOS the bundle runs on: the first that enforces the app's launch constraint
 * (`mac.mjs` `LAUNCH_PARENT`, macOS 14), since its helper takes a client by the app's signature
 * alone; `SMAppService`'s first, macOS 13, would serve a binary any process could start.
 */
export const SERVICE_MACOS = "14.0";

/** Each Mac's machine, as `clang -arch` names it. */
const ARCH = Object.freeze({ "darwin-arm64": "arm64", "darwin-x64": "x86_64" });

/** The bundle's `Info.plist`: its id, its tool, release `version`, and no Dock icon. */
export function serviceInfo(version) {
  const entries = {
    CFBundleIdentifier: SERVICE.id, CFBundleExecutable: SERVICE.tool,
    CFBundleName: SERVICE.bundle.replace(/\.app$/, ""), CFBundlePackageType: "APPL",
    CFBundleShortVersionString: String(version), CFBundleVersion: String(version),
    LSMinimumSystemVersion: SERVICE_MACOS,
  };
  return ['<?xml version="1.0" encoding="UTF-8"?>',
          '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" ' +
            '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
          '<plist version="1.0">', "<dict>",
          ...Object.entries(entries).flatMap(([key, value]) =>
            [`\t<key>${key}</key>`, `\t<string>${value}</string>`]),
          "\t<key>LSUIElement</key>", "\t<true/>", "</dict>", "</plist>", ""].join("\n");
}

/** The compiler's command for `system`, writing the tool at `out`. */
export function compileArgv(system, out) {
  const root = SYSTEMS.darwin.root;
  const quoted = (value) => `"${value}"`;
  return ["xcrun", "clang", "-x", "objective-c", "-fobjc-arc", "-O2", "-Wall", "-Werror",
          "-arch", ARCH[system], `-mmacosx-version-min=${SERVICE_MACOS}`,
          `-DTA_ROOT=${quoted(root)}`, `-DTA_BUNDLE=${quoted(SERVICE.bundle)}`,
          `-DTA_RUNTIME=${quoted(PROVEN.runtime)}`, `-DTA_HELPER=${quoted(PROVEN.helper)}`,
          `-DTA_PLIST=${quoted(`${DAEMON_LABEL}.plist`)}`,
          "-framework", "Foundation", "-framework", "Security", "-framework",
          "ServiceManagement", "-o", out, join(here, "service.m")];
}

/** Release `version`'s service bundle for `system`, built unsigned into `out`. */
export function packageService({ version, system, out }) {
  if (!APP_SYSTEMS.includes(system)) {
    throw new Error(`the service bundle is built for a Mac, not ${JSON.stringify(system)}`);
  }
  const bundle = join(out, SERVICE.bundle);
  rmSync(bundle, { recursive: true, force: true });
  const contents = join(bundle, "Contents");
  mkdirSync(join(contents, "MacOS"), { recursive: true });
  mkdirSync(join(contents, "Library", "LaunchDaemons"), { recursive: true });
  writeFileSync(join(contents, "Info.plist"), serviceInfo(version));
  writeFileSync(join(contents, "Library", "LaunchDaemons", `${DAEMON_LABEL}.plist`),
                serviceDaemon());
  const argv = compileArgv(system, join(bundle, SERVICE_TOOL));
  const done = spawnSync(argv[0], argv.slice(1), { encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`the service tool did not compile: ${(done.stderr ?? "").trim()
      || done.error?.message || `status ${done.status}`}`);
  }
  return bundle;
}

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  console.log(`built, unsigned: ${packageService({
    version: flag("--version"), system: flag("--system"), out: resolve(flag("--out")) })}`);
}
