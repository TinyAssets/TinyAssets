# untangle/device-install-macos-signed: research and design (2026-12-20)

`untangle/device-install-macos-signed` is `device-root-install.md`'s open line (its "Slice 2,
as built", Owed):

> The signed path, `untangle/device-install-macos-signed`, once Founder ask 1's certificates
> are stored. It brings: a notarized `.pkg`; `SMAppService`, its plist in the signed bundle;
> the client checked by Team ID (`LOCAL_PEERTOKEN`); the app and runtime signed with Developer
> ID; the manifest's signing kind for each macOS file, `developer-id` or `ad-hoc`, with only a
> dev build accepting `ad-hoc` (§14's plan 3).

`docs/commitments.md`'s `place-desktop` row and `tasks.md` PL6 are owed on it. The founder has
not stored the certificate yet, so this branch builds every part that needs none, and the
release becomes one dispatch once it is stored: where a step needs the Developer ID identity or
the notary's key and they are absent, the release fails naming the missing secret (Fact 8),
never signing ad hoc. The research came first (Fact 14), read from `main` at `d7f5de1df`.

## Research, every source read 2026-12-20

### 1. What the repository already has

- **The app** is signed Developer ID and notarized by `build/sign-app.mjs` in the release's
  `sign-app` job (`app-store`, `desktop-release-signed.md`). Its pinned Node,
  `Contents/Helpers/node`, is signed there too, with the hardened runtime and exactly the
  protected install's runtime entitlements (`mac.mjs` `OWN_ENTITLEMENTS`), and notarized with
  the app. Until the founder's secrets are stored the job fails, naming each.
- **The protected install on a Mac** is the dev path ("Slice 2, as built"): the attested
  release's `tinyassets-install`, run by `sudo sh`, installs into `/Library/Application
  Support/TinyAssets`; the runtime is nodejs.org's Node re-signed ad hoc there
  (`system.ts` `signRuntime`); the helper is a legacy launch daemon in
  `/Library/LaunchDaemons`; its client is checked by the socket file's owner and mode alone.
- **The release manifest** (`release.json`) names each file by size and SHA-256; it holds no
  macOS code, so it says nothing of a signature. `fetchRelease` fetches every file it names.
- **The helper is Node.** Node 22 has no foreign-function interface and no `getsockopt`, so it
  cannot read a socket's `LOCAL_PEERTOKEN` or call the Security framework itself.

### 2. `SMAppService` daemons [A1][A2][A3][A4]

- `SMAppService.daemon(plistName:)` names "a property list in the calling app's
  `Contents/Library/LaunchDaemons` directory" [A1]. The plist names its executable by
  `BundleProgram`, "an app-bundle relative path" mapping to `execv`'s first argument, and
  "only supported for plists that are installed using SMAppService" [A5]; `ProgramArguments`
  is `execv`'s second.
- `register()`: for a daemon, "the system won't bootstrap the LaunchDaemon until an admin
  approves the LaunchDaemon in System Preferences", then "on each subsequent boot" [A2]. The
  first `register` answers error 1, and macOS shows "Background Items Added … Do you want to
  allow this?" [A4]. An app depending on its helper "needs to check the authorization state"
  and call `openSystemSettingsLoginItems()` [A3].
- **Who registers.** Apple's own package sample installs a GUI-less app holding the plist and
  "an executable to register the agent" into `/Library/Application Support/<developer>`, and
  registers by "invoking the command line app inside the app bundle" [A6]. DTS: "`SMAppService`
  is really intended to be used by apps" [A7]. Community reports, not Apple's, say a root
  `postinstall` does not register reliably [C1]. So the user's own session registers.
- **Signing.** DTS: sign "both your embedded helper and your app with the same Apple-issued
  code-signing identity"; ad hoc, the approval is lost at a restart [A8]. A Team ID is needed:
  only the Developer ID path uses it.
- **A label is one job.** The dev path's legacy plist uses the same label
  (`io.tinyassets.helper`), so moving to the signed path boots it out and removes it first.

### 3. The client's Team ID by `LOCAL_PEERTOKEN` [A9][A10]

- DTS: `LOCAL_PEERTOKEN` is "a public, supported API" on macOS 13 and later; with
  `getsockopt()` on an accepted descriptor it gives the peer's audit token, captured "when the
  peer connects", proof against PID reuse, and usable "wherever" the Security framework takes
  one [A9].
- The peer's code is found by `SecCodeCopyGuestWithAttributes` with the token
  (`kSecGuestAttributeAudit`) and checked by `SecCodeCheckValidity` against a requirement.
- A Developer ID requirement, per TN3127: `anchor apple generic` and the Developer ID
  intermediate's marker (`certificate 1[field.1.2.840.113635.100.6.2.6]`), the leaf's
  (`certificate leaf[field.1.2.840.113635.100.6.1.13]`), and `certificate leaf[subject.OU]`,
  "where you'll find the Team ID"; those markers mean something only under `anchor apple
  generic` [A10]. Ad-hoc code's requirement is "tied to that specific version of the code", so
  it names no stable identity [A10].
- **How Node gets there.** Node can hand a child process a socket as one of its standard
  descriptors: an `<Stream>` in `stdio` "that refers to a tty, file, socket, or a pipe" is
  shared, its descriptor duplicated into the child [N1]. So the helper hands each accepted
  connection, at descriptor 3, to a small native tool that reads the token and checks the
  requirement, and serves the connection only once it says yes.
- **A check CI can run with no certificate of ours:** Node's own macOS release is signed
  Developer ID by its foundation's team, so a Node client must pass a requirement naming that
  team and fail one naming another; the same Node re-signed ad hoc must fail both.

### 4. The installer package and notarization [A11][A12][A13]

- `pkgbuild --nopayload --scripts <dir>` makes a package of scripts alone; `--sign`,
  `--keychain` and `--timestamp` sign it [A11]. The notary takes "signed flat installer
  packages", and `stapler` staples a "flat installer package"; a bare binary can be notarized
  but not stapled [A12].
- A network installer's downloads are notarized on their own [A12]: here the release's Mac
  code is the app (notarized), its runtime (the app's own Node, notarized with it) and the
  service bundle (notarized on its own).
- `spctl --assess --type install` assesses a package as Gatekeeper does at its open [G1].
- **Who runs `postinstall`.** As root when the installer asks for an administrator; the GUI
  user is the owner of `/dev/console` (root at the login window) [C2].
- **The certificate.** A Developer ID Installer certificate is its own certificate, made by
  the Account Holder as the Application one is [A13]. A `.p12` may hold both identities, and
  each tool picks its own by name.

### 5. The trust root stays the attested manifest

§13 chose the attested release manifest on both systems. A signed `.pkg` adds Gatekeeper's
check of the download at its open, and nothing it installs is outside the manifest: its
`postinstall` runs the release's own `tinyassets-install`, which checks what it fetches as
before. Its code (the runtime and the service) is checked twice: by the manifest's SHA-256 and
by its Developer ID signature against the Team ID the attested manifest names.

## Decisions

1. **The signing kind is the manifest's, file by file.** Each macOS code file in
   `release.json` carries `signing` (`developer-id` or `ad-hoc`), and a release with a
   `developer-id` file names its `team` (the Team ID, ten capitals and digits). Each Mac
   (`APP_SYSTEMS`) has two such files: `runtime-<system>`, the app's own signed Node, and
   `TinyAssets-Helper-<system>.zip`, the service bundle (`release.ts` `macFiles`). A release
   with neither for a Mac is `ad-hoc` there, its runtime re-signed ad hoc at the install (the
   dev path); one with only one, or with two kinds, is refused (`macSigning`). Each Mac's
   files are fetched only on that Mac (`fetchedOn`).
2. **Only a dev build's installer accepts `ad-hoc`.** `build-release.mjs` builds the installer
   with the kinds it accepts (`TA_SIGNING_ACCEPTED`): `developer-id` alone, unless `--dev`,
   which the root trials pass and the release workflow never does (the guard holds it). A
   release build needs `--signed <dir>`, the signing jobs' output, and refuses without it.
   The installer refuses a release of a kind it doesn't accept before it installs anything,
   and the install's own `manifest.json` records the kind and Team ID.
3. **The Team ID comes from the certificate.** The signer reads it from the signed app
   (`codesign --display`'s `TeamIdentifier`) and writes it beside the signed files
   (`signing-<system>.json`); the build requires one kind and one team across both Macs and
   writes it into the attested manifest. No Team ID is typed into the repository, so the
   founder's certificate alone decides it, and the attestation vouches for it from there.
4. **The service bundle**, `TinyAssets Helper.app` (`io.tinyassets.helper`), is built on a Mac
   by `build/service.mjs` beside the app, and signed and notarized with it:
   - `Contents/MacOS/tinyassets-service`, one Objective-C tool (`build/service.m`):
     `register`, `unregister`, `status` and `approve` (`SMAppService`, Login Items), `peer`
     (the client check, §3), and `daemon`;
   - `Contents/Library/LaunchDaemons/io.tinyassets.helper.plist`: `BundleProgram` that tool,
     `ProgramArguments` `daemon`, kept alive on failure as the legacy plist;
   - `daemon` runs only from the bundle at the install's root (its path built in from
     `system.ts`) and then `execv`s the install's `runtime/node` on `lib/helper.mjs`, so a copy
     of the bundle a user registers elsewhere starts nothing of theirs as root.
5. **The runtime is the app's Node, signed once.** The signing job copies the signed,
   notarized `Contents/Helpers/node` out as `runtime-<system>`. A Mach-O's signature is in the
   file, so the copy is still signed (identifier `node`). One Node is signed, notarized and
   run, by the app and by the install (`device-node.md`'s "one Node").
6. **The install on `developer-id`:** the runtime is the release's signed file, checked by
   `codesign --verify --strict` against the team's requirement and by `runtimeOpen` (hardened,
   V8's three entitlements alone), never re-signed; the service bundle is unpacked into the
   root, checked by `codesign --verify --deep --strict` against the team's requirement with
   its identifier; the legacy plist is booted out and removed; the user who asked registers it
   (`launchctl asuser`, then the tool as that user), and a helper already running is restarted
   (`launchctl kickstart -k`). Neither failing fails the install: the app registers it too,
   and the words say to allow TinyAssets in Login Items. On `ad-hoc` (a dev build), as before.
7. **The proof on `developer-id`** checks both signatures against the install's Team ID as
   well as their SHA-256s (§6: "On macOS it also checks the app's code signature against the
   Team ID"). Either failing is `tampered`.
8. **The client by Team ID.** On a `developer-id` install, the helper serves a connection only
   once `tinyassets-service peer` says its peer is the app: `anchor apple generic`, identifier
   `io.tinyassets.desktop`, the Developer ID markers and the install's Team ID. A refused one
   is closed unanswered. The socket's owner and mode still hold first. On `ad-hoc`, the socket
   alone, as before (§14).
9. **The `.pkg`**, `TinyAssets-Install.pkg`, made by `build/sign-install.mjs` in a Mac job of
   its own (`sign-install`, `app-store`) after `build`: no payload; its `postinstall` runs the
   release's own `tinyassets-install` for the console user (`--uid`, `/dev/console`'s owner),
   so a login window's root is refused by the installer itself. Developer ID kind: signed by
   the `Developer ID Installer` identity, notarized, stapled, and assessed by Gatekeeper as
   `Notarized Developer ID`; ad hoc (the pull request's check): unsigned. It is attested and
   listed in `SHA256SUMS`, not in `release.json`, as the app's zips: no install fetches it. A
   release with `developer-id` files is not checked without it.
10. **One certificate secret, both identities.** The Installer identity goes in the same
    `.p12` as the Application one (`APPLE_DEVELOPER_ID_CERT_P12_B64`), so no new secret is
    named; a keychain missing the identity a step signs with fails that step, naming the
    secret and the identity (`docs/host-actions.md` gains the Installer certificate).
11. **The app registers and asks for approval.** Its Install button, on a Mac where the
    service bundle is installed and not enabled, runs the tool's `register` and `approve`
    (Login Items) instead of opening the release page; the window's words name the `.pkg` and
    the approval.
12. **Not here: the helper installing and updating the app** (`release.json` gaining `app`,
    owed by `desktop-release-signed.md`). It moves the app itself under the root, with its own
    update path (§10), a design of its own after the first signed install shows how the signed
    path behaves; owed on its own line (`untangle/device-install-app`).

## Owed

- [ ] `live:` the first signed release run (`platform-desktop-release.yml`, dispatched once the
  founder has stored the certificate with both identities): `sign-app` signing and notarizing
  the app and the service bundle, `signing-<system>.json` naming the team, `check-app`'s
  service check against that team, `sign-install` notarizing and stapling
  `TinyAssets-Install.pkg` with Gatekeeper's `Notarized Developer ID`, attested and published.
- [ ] `live:` the founder's first signed protected install, from that release's
  `TinyAssets-Install.pkg` opened in Finder: Gatekeeper's one question, the administrator's
  password, "Background Items Added" and the approval in Login Items (or the app's Install
  button doing it), `sudo launchctl print system/io.tinyassets.helper` showing the bundle's
  program, the window's install `proven` with SIP on, and the app served while a copy of the
  app re-signed ad hoc is refused by the helper.
- [ ] The helper installing and updating the app (`release.json` gains `app`), the app under
  the root (§3), `untangle/device-install-app`.

## Sources (read 2026-12-20)

- [A1] Apple, `SMAppService.daemon(plistName:)`:
  https://developer.apple.com/documentation/servicemanagement/smappservice/daemon(plistname:)
- [A2] Apple, `SMAppService.register()`:
  https://developer.apple.com/documentation/servicemanagement/smappservice/register()
- [A3] Apple, "Updating helper executables from earlier versions of macOS":
  https://developer.apple.com/documentation/servicemanagement/updating-helper-executables-from-earlier-versions-of-macos
- [A4] Apple Developer Forums 802443, "Getting Started with SMAppService" (DTS):
  https://developer.apple.com/forums/thread/802443
- [A5] launchd.plist(5): https://keith.github.io/xcode-man-pages/launchd.plist.5.html
- [A6] Apple, "Updating your app package installer to use the new Service Management API":
  https://developer.apple.com/documentation/servicemanagement/updating-your-app-package-installer-to-use-the-new-service-management-api
- [A7] Apple Developer Forums 771162 (DTS): https://developer.apple.com/forums/thread/771162
- [A8] Apple Developer Forums 799910 (DTS): https://developer.apple.com/forums/thread/799910
- [A9] Apple Developer Forums 850777, "Is LOCAL_PEERTOKEN a supported way to authenticate
  AF_UNIX peers?" (DTS): https://developer.apple.com/forums/thread/850777
- [A10] Apple, TN3127 "Inside Code Signing: Requirements":
  https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements
- [A11] pkgbuild(1): https://keith.github.io/xcode-man-pages/pkgbuild.1.html
- [A12] Apple, "Customizing the notarization workflow":
  https://developer.apple.com/documentation/security/customizing-the-notarization-workflow
- [A13] Apple, "Create Developer ID certificates":
  https://developer.apple.com/help/account/certificates/create-developer-id-certificates
- [G1] spctl(8): https://keith.github.io/xcode-man-pages/spctl.8.html
- [N1] Node.js 22, `child_process` `options.stdio`:
  https://nodejs.org/docs/latest-v22.x/api/child_process.html#optionsstdio
- [C1] Community reports of `register` from a package's `postinstall` (not Apple's): Apple
  Developer Forums 729536 and 748124, and reportmate-client-mac issue 156:
  https://github.com/reportmate/reportmate-client-mac/issues/156
- [C2] installer-dev list, "Run flat package postscript as root" (2012):
  https://lists.apple.com/archives/installer-dev/2012/Aug/msg00049.html
