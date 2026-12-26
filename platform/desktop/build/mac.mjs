// The packaged Mac app's settings, as data (`docs/decisions/untangle-2026-11/
// desktop-release.md`): its name and icon (its bundle id is `install/system.ts`
// `APP_BUNDLE_ID`, which a Developer ID install's helper serves alone), Electron's fuses as
// `package.mjs` flips them and the package check reads them back (`test/packaged.mjs`), the
// launch constraint its binary is signed with, and each kind of signature `sign-app.mjs` and
// `sign-install.mjs` make. It loads only the repository's own code, which loads only `node:`
// modules, so the signing jobs, which install nothing, read it.
import { APP_NODE } from "../app/runner-bundle.ts";
import { RUNTIME_ENTITLEMENTS } from "../install/system.ts";

/** The app's name: its bundle's (`TinyAssets.app`), its menu's and its windows'. */
export const PRODUCT = "TinyAssets";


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
 * The launch constraint the app's own binary is signed with, on the process that starts it
 * (`codesign --launch-constraint-parent`), as facts that each hold: launchd alone
 * (`is-init-proc`), which starts it whenever Finder, the Dock or `open` open the app. The kernel
 * refuses its start by any other process (macOS 14 and later, SIP on), so no program of the user's
 * starts it as its own child: not as a utility process of another Electron that hands it a
 * script (`--type=utility`), which never reaches the app's own code (`app/arguments.ts`), and
 * which the protected install's helper would take as the app by its signature
 * (`docs/decisions/untangle-2026-11/device-install-macos-signed.md` §8). Chromium's children,
 * the app's own runner among them, are the helper apps' binaries, which carry no constraint.
 */
export const LAUNCH_PARENT = Object.freeze(["is-init-proc"]);

/**
 * The code in the app signed with entitlements of its own, whatever the kind, by its path in
 * the app: the pinned Node with exactly the protected install's runtime's
 * (`install/system.ts` `RUNTIME_ENTITLEMENTS`: V8's, and none that lets a process of the
 * user's into it), as it runs there, never the app's.
 */
export const OWN_ENTITLEMENTS = Object.freeze({ [`Contents/${APP_NODE}`]: RUNTIME_ENTITLEMENTS });

/**
 * Each kind of signature, by the name the workflows give it: the identity `codesign` signs with
 * (`-` is ad hoc), the entitlements every piece of code is signed with, whether it is
 * timestamped, and what `codesign --display` says of a bundle signed so; the GitHub environment
 * whose secrets it needs and those secrets by name, or none; and what Gatekeeper's assessment
 * (`spctl --assess`) says of the app, or null where Gatekeeper accepts nothing so signed. Every
 * kind signs with the hardened runtime and V8's JIT. A kind with secrets signs with the
 * certificate they hold and has the app notarized and its ticket stapled (`sign-app.mjs`).
 * The Mac's installer package (`sign-install.mjs`) is signed by the kind's `installer`
 * identity, from the same certificate's secrets, or not at all (null), and assessed by
 * Gatekeeper as `installAssessed` says (`device-install-macos-signed.md`).
 */
export const SIGNING = Object.freeze({
  // The package check's, on every pull request, which holds no secret. Ad-hoc code has no Team
  // ID, but signed by one identity inside-out, Electron's frameworks load in its helpers with
  // library validation on: the package check launches it without
  // `disable-library-validation` (desktop-release.md).
  "ad-hoc": Object.freeze({
    identity: "-",
    entitlements: Object.freeze(["com.apple.security.cs.allow-jit"]),
    timestamp: false,
    says: /^Signature=adhoc$/m,
    environment: null,
    secrets: null,
    assessed: null,
    installer: null,
    installAssessed: null,
  }),
  // The release's: the founder's Developer ID Application certificate, in the keychain the
  // signer makes for it with the Installer one (`installer` below), both from one `.p12`, so
  // `codesign` picks the Application identity by its name; and Apple's notarization by the App
  // Store Connect key the iOS release uploads with, both in `app-store`, the environment of
  // Apple's signing, whose every use waits for its review (`desktop-release-signed.md`).
  "developer-id": Object.freeze({
    identity: "Developer ID Application",
    entitlements: Object.freeze(["com.apple.security.cs.allow-jit"]),
    timestamp: true,
    says: /^Authority=Developer ID Application: /m,
    environment: "app-store",
    secrets: Object.freeze({
      certificate: "APPLE_DEVELOPER_ID_CERT_P12_B64",
      password: "APPLE_DEVELOPER_ID_CERT_PASSWORD",
      notaryKey: "APP_STORE_CONNECT_API_KEY_B64",
      notaryKeyId: "APP_STORE_CONNECT_API_KEY_ID",
      notaryIssuer: "APP_STORE_CONNECT_API_ISSUER_ID",
    }),
    assessed: /^source=Notarized Developer ID$/m,
    // The founder's Developer ID Installer certificate, exported with the Application one into
    // the same `.p12` (`docs/host-actions.md`).
    installer: "Developer ID Installer",
    installAssessed: /^source=Notarized Developer ID$/m,
  }),
});
