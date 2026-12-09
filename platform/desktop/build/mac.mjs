// The packaged Mac app's settings, as data (`docs/decisions/untangle-2026-11/
// desktop-release.md`): its name, bundle id and icon, Electron's fuses as `package.mjs` flips
// them and the package check reads them back (`test/packaged.mjs`), and each kind of signature
// `sign-app.mjs` makes. It loads only the repository's own code, which loads only `node:`
// modules, so the signing job, which installs nothing, reads it.
import { APP_NODE } from "../app/runner-bundle.ts";
import { RUNTIME_ENTITLEMENTS } from "../install/system.ts";

/** The app's name: its bundle's (`TinyAssets.app`), its menu's and its windows'. */
export const PRODUCT = "TinyAssets";

/**
 * The app's bundle id: its own, not the iOS app's (`io.tinyassets.app`). The keychain grants
 * the app's items to it, with the Team ID, once the app is Developer ID-signed.
 */
export const BUNDLE_ID = "io.tinyassets.desktop";

/** The app's icon, by its path from the repository's root. */
export const ICON = "assets/brand/tinyassets-app.icns";

/**
 * Electron's fuses (Electron's security checklist, item 19), each set, on or off, with why,
 * by `@electron/fuses`' name for it. Every fuse of the Electron the app is packaged with has
 * its entry: the packaging refuses a wire with a fuse this table leaves out
 * (`strictlyRequireAllFuses`), and the package check refuses one it reads that differs.
 */
export const FUSES = Object.freeze({
  // Off: no process of the user's runs code as the app's binary by `ELECTRON_RUN_AS_NODE`, and
  // so as the app the keychain grants "TinyAssets Safe Storage" to (`desktop-release.md`). The
  // runner's hooks and engines run on the release's pinned Node the app carries
  // (`APP_NODE`), and the runner is a utility process, which needs no fuse; with it off,
  // `child_process.fork` throws, and nothing of the app's calls it (`device-node.md`).
  RunAsNode: false,
  // The app keeps nothing in cookies (its sign-in is sealed by `safeStorage`), and on would
  // open the keychain at every start, which is one-way.
  EnableCookieEncryption: false,
  // `NODE_OPTIONS` ignored: the runner's calls go by `net.fetch`, on the system's trust.
  EnableNodeOptionsEnvironmentVariable: false,
  // No `--inspect` and no inspector by signal into the main process, which holds the keys.
  EnableNodeCliInspectArguments: false,
  // `app.asar` checked at load against the digest the signature seals.
  EnableEmbeddedAsarIntegrityValidation: true,
  // Only `app.asar` is loaded as the app: no folder beside it, no `default_app.asar`.
  OnlyLoadAppFromAsar: true,
  // No snapshot of the app's own.
  LoadBrowserProcessSpecificV8Snapshot: false,
  // The page is served on `app://`, never `file:`.
  GrantFileProtocolExtraPrivileges: false,
  // Electron's default: no reason to slow WebAssembly.
  WasmTrapHandlers: true,
});

/**
 * The code in the app signed with entitlements of its own, whatever the kind, by its path in
 * the app: the pinned Node with exactly the protected install's runtime's
 * (`install/system.ts` `RUNTIME_ENTITLEMENTS`: V8's, and none that lets a process of the
 * user's into it), as it runs there, never the app's.
 */
export const OWN_ENTITLEMENTS = Object.freeze({ [`Contents/${APP_NODE}`]: RUNTIME_ENTITLEMENTS });

/**
 * Each kind of signature, by the name the release workflow gives it: the identity `codesign`
 * signs with (`-` is ad hoc), the entitlements every piece of code is signed with, whether it
 * is timestamped, and what `codesign --display` says of a bundle signed so. Every kind signs
 * with the hardened runtime and V8's JIT. A kind with no identity signs nothing.
 */
export const SIGNING = Object.freeze({
  // Before any Apple certificate. Ad-hoc code has no Team ID, but signed by one identity
  // inside-out, Electron's frameworks load in its helpers with library validation on: the
  // package check launches it without `disable-library-validation` (desktop-release.md).
  "ad-hoc": Object.freeze({
    identity: "-",
    entitlements: Object.freeze(["com.apple.security.cs.allow-jit"]),
    timestamp: false,
    says: /^Signature=adhoc$/m,
  }),
  // The founder's Developer ID Application certificate, which the signed release
  // (`untangle/desktop-release-signed`) names here, with notarization.
  "developer-id": Object.freeze({
    identity: null,
    entitlements: Object.freeze(["com.apple.security.cs.allow-jit"]),
    timestamp: true,
    says: /^Authority=Developer ID Application: /m,
  }),
});
