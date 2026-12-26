# untangle/device-install-macos-signed as built (2026-12-20)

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

### 6. Who may start the app's binary [L1][L2][L3][L4] (read 2026-12-26)

- A packaged Electron binary given `--type=utility` starts as a utility process, not the app:
  its `main.ts` never loads, so no check of the app's own (§8) sees the start. A process of the
  user's could start it so as its own child (another Electron's `--browser-subprocess-path`)
  and have it run a script of its own, while the helper, checking only the signature, takes it
  as the app (review of #6182 at `b49077e41`). No fuse covers `--type`.
- A launch constraint, in the binary's own signature, is a set of facts the kernel checks at
  `execve` and `posix_spawn` of the binary: on itself, its parent and its responsible process.
  "If any of the constraints aren't met, macOS doesn't run the program" [L1]; `open` says
  "Launch failed", and AMFI logs a launch constraint violation [L3]. Third-party code may carry
  them from macOS 14 [L1][L3]; macOS 13 ignores them, and so does a Mac with System Integrity
  Protection off [L5], as the hosted Macs run (`device-root-install.md`), where the protected
  install is `unprotected` anyway. So CI reads the constraint from the signature, and a Mac
  with SIP on sees it refuse a start.
- `is-init-proc` holds for a process whose parent is launchd [L1]. Every app start the user
  makes (Finder, the Dock, `open`, a login item) is launchd's, by Launch Services; any start by
  another process of the user's is refused. DTS suggests this parent constraint for
  an app no other process should start [L2]. The facts are only ANDed and ORed: no `not`, so no
  constraint names the arguments.
- Chromium's own children (renderer, GPU, network, the app's runner) are the helper apps'
  binaries, each its own bundle (`TinyAssets Helper (…).app`), which carry no constraint, and
  the pinned Node is `Contents/Helpers/node`: the constraint is on `Contents/MacOS/TinyAssets`
  alone, given at the bundle's signing, which is that binary's signature.
- What it leaves: launchd may still start the binary with `--type=utility` (`open --args`, or
  a launch agent of the user's). Such a child finds its parent's Mojo invitation by the Mach
  bootstrap name `<bundle id>.MachPortRendezvousServer.<parent pid>`, here launchd's pid 1, so
  only a process that registered that name in the user's launchd domain (a launch agent's
  `MachServices`, which macOS announces as a background item) and spoke Chromium's rendezvous
  and Mojo protocols could hand it a script. Chromium can check that server's signature
  (`MachPortRendezvousValidatePeerRequirements`), off by default [L4]. That is owed, below.

### 7. The trust root stays the attested manifest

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
   `TinyAssets-Service-<system>.zip`, the service bundle (`release.ts` `macFiles`). A release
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
4. **The service bundle**, `TinyAssets Service.app` (`io.tinyassets.helper`), is built on a Mac
   by `build/service.mjs` beside the app, and signed and notarized with it. Its name is
   `system.ts` `SERVICE.bundle`'s alone, and not `TinyAssets Helper.app`, which names
   Electron's own helper apps in the app's `Contents/Frameworks` (review of #6182):
   - `Contents/MacOS/tinyassets-service`, one Objective-C tool (`build/service.m`):
     `register`, `status` and `approve` (`SMAppService`, Login Items), `peer` (the client
     check, §3), and `daemon`; no verb unregisters, since every process of the user's can run
     the tool and `SMAppService` unregisters for the bundle that registered without asking an
     administrator (review of #6182 at `4b1686684`);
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
   its identifier; the legacy plist is booted out where its job is loaded, and removed; the
   user who asked registers it (`launchctl asuser`, then the tool as that user), and a daemon
   already enabled is restarted on the new files (`launchctl kickstart -k`)
   (`install.ts` `signedService`). Only `requires-approval` leaves the install standing, the
   words saying to allow TinyAssets in Login Items, which the tool opens (the app's Install
   button asks again); Login Items failing to open is said with its reason and fails nothing,
   since the words name the way there. Any other register outcome, `asuser` or `sudo` failing,
   a loaded legacy job not stopped, or an enabled daemon not restarted fails the install,
   naming what failed (Fact 8; review of #6182). On `ad-hoc` (a dev build), as before.
7. **The proof on `developer-id`** checks both signatures against the install's Team ID as
   well as their SHA-256s (§6: "On macOS it also checks the app's code signature against the
   Team ID"). Either failing is `tampered`.
8. **The client by Team ID.** On a `developer-id` install, the helper serves a connection only
   once `tinyassets-service peer` says its peer is the app: `anchor apple generic`, identifier
   `io.tinyassets.desktop`, the Developer ID markers and the install's Team ID. A refused one
   is closed unanswered. The socket's owner and mode still hold first. Each check is a process
   of root's, so at most `CLIENT_CHECKS` (2) of a user's run at once, the app holding one
   connection (`app/store.ts` `Connection`) and a second covering its reconnect; more are
   closed unchecked. A check still running at `PEER_CHECK_MS` (3 s; a token read and a
   signature check take milliseconds) is killed and its connection closed (review of #6182).
   On `ad-hoc`, the socket alone, as before (§14).
   The check proves the client's code, not who drives it. So the app's own binary runs only
   as launchd starts it: its signature carries the launch constraint `is-init-proc` on its
   parent (`build/mac.mjs` `LAUNCH_PARENT`, `sign-app.mjs`; research §6), which the kernel
   checks at the binary's start, before any of its code or arguments, so no process of the
   user's starts it as its own child, as a utility process of another Electron
   (`--type=utility`) whose script never reaches the app's code among them. macOS enforces it
   from 14, so the service bundle is built for 14 and later (`build/service.mjs`
   `SERVICE_MACOS`): the helper never takes a client on a macOS that would not. The package
   check opens the app by `open` for every check, and `launch` reads the constraint from the
   binary's signature (slot 9, `is-init-proc`). With SIP on it starts the binary from its own
   process, plain and with `--type=utility`, and needs both killed at their start; the hosted
   Macs run with SIP off, which enforces no launch constraint, so there it says it did not see
   the refusal, which the founder's first signed install sees (Owed) (review of #6182 at
   `b49077e41`). And a packaged app, started as the app, takes no command-line argument of a
   caller's: given any, it says why and exits 1 before any window (`app/arguments.ts`,
   `main.ts`). It needs none: its one read of a switch, `lifecycle.ts`'s `--ozone-platform`,
   matters only to a run from this tree with no display. Chromium and Electron read many
   switches that hand it to a caller's program (`--remote-debugging-port`,
   `--renderer-cmd-prefix`, `--js-flags` …), none of which a fuse covers, so it refuses them
   all rather than a list. Node's inspector switches and signal and its start as Node are the
   fuses' (`EnableNodeCliInspectArguments` and `RunAsNode` off, `build/mac.mjs`). The package
   check's `launch` and `as-node-off` see the refusal, so `launch` no longer reads the
   packaged window's page over CDP; it reads the page's first view, which the app says
   (`window.ts`) (`desktop-release.md`, corrected) (reviews of #6182 at `4b1686684` and
   `1dc6f0047`). What else a process of the user's could use, its environment (`NODE_OPTIONS`
   is a fuse's) or the system's own automation, which macOS asks the user to allow, is not a
   command-line switch and is not refused here.
9. **The `.pkg`**, `TinyAssets-Install.pkg`, made by `build/sign-install.mjs` in a Mac job of
   its own (`sign-install`, `app-store`) after `build`: no payload; its `postinstall` runs the
   release's own `tinyassets-install` for the console user (`--uid`, `/dev/console`'s owner),
   so a login window's root is refused by the installer itself. Developer ID kind: signed by
   the `Developer ID Installer` identity, refused unless its team (the identity's name in
   parentheses) is the built release's `team` (review of #6182), notarized, stapled, and
   assessed by Gatekeeper as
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
    the approval. The app runs the tool as the owner (`app/service.ts`), so its layer takes
    `node:child_process` and `serviceTool` (`ci/kit/layers.ts`), the one way to reach
    `SMAppService`, which registers only from the service's own bundle.
12. **Not here: the helper installing and updating the app** (`release.json` gaining `app`,
    owed by `desktop-release-signed.md`). It moves the app itself under the root, with its own
    update path (§10), a design of its own after the first signed install shows how the signed
    path behaves; owed on its own line (`untangle/device-install-app`).

## As built

- `platform/desktop/install/release.ts`: `macFiles`, `signedRecord`, `fetchedOn`,
  `INSTALL_PKG`, `Asset.signing`, `Release.team`, `macSigning`, `acceptedSigning`;
  `verify.ts` fetches a Mac's code on that Mac alone.
- `platform/desktop/install/system.ts`: `SIGNING_KINDS`, `TEAM_ID`, `APP_BUNDLE_ID`, `SERVICE`,
  `serviceTool`, `teamRequirement`, `clientRequirement`, `signedPieces`, `serviceDaemon`, and
  macOS's `signed` (`codesign --verify`, `ditto`, `launchctl asuser`, `kickstart`).
- `platform/desktop/install/install.ts`, `main.ts` (`TA_SIGNING_ACCEPTED`), `proof.ts` (each
  signed piece checked at every start); `build-release.mjs` (`--signed`, `--dev`),
  `check-release.mjs` (one kind per Mac, the package where it is Developer ID's).
- `platform/desktop/build/service.m`, `service.mjs`, `package.mjs` (the bundle beside the
  app), `sign-app.mjs` (both bundles, the runtime copied out, `signing-<system>.json`),
  `sign-install.mjs`, `mac.mjs` (`installer`, `installAssessed`), `runner.mjs`.
- `platform/desktop/helper/peer.ts`, `helper.ts` (`client`), `main.ts`.
- `platform/desktop/build/mac.mjs` `LAUNCH_PARENT` and `sign-app.mjs`: the app's binary
  signed to start with launchd alone as its parent (`guards/sign-app.test.ts`); `service.mjs`
  builds the service bundle for macOS 14 and later.
- `platform/desktop/app/arguments.ts` and `main.ts`: a packaged app takes no argument;
  `window.ts` says the page's first view; `desktop/guards/security.test.ts` holds the rule and
  the two fuses, and `test/packaged.mjs` `launch` (the package check's step 4, and the
  release's check) and `as-node-off` (step 7) see the refusal on a Mac, the app opened by
  `open`; `launch` also reads the binary's launch constraint, and with SIP on sees its start
  by any process but launchd refused.
- `platform/desktop/app/service.ts`, `install.ts`, and the window's words (`page/window.js`):
  the hint names the `.pkg` and Login Items, and two stale claims that the install came from
  the app's own files until it installs from signed releases are gone (Fact 17).
- `platform/desktop/test/packaged.mjs` `service`: the bundle's signature, its daemon's plist
  where `SMAppService` reads it (registered from the bundle as the runner's user, and left so
  on a hosted Mac new each job; before it, `status` says `not-found`, which macOS answers for
  a daemon never registered, as the first run showed), `daemon` refused from a copy, and
  `peer` on a real connection: this runner's Node, Node's own Developer ID release, taken under
  Node's Team ID and refused under another, an ad-hoc copy of it refused, a descriptor that is
  no socket refused; on Developer ID, the app as `clientRequirement`, the
  bundle as its team's, and Gatekeeper's `Notarized Developer ID`.
- `.github/workflows/platform-desktop-release.yml`: `sign-app` signs both bundles, `check-app`
  runs `service`, `build` builds from `--signed`, `sign-install` (`app-store`, the same five
  secrets) builds the package, `attest` needs it and attests it, the notes name it.
  `.github/workflows/platform-desktop-package.yml` steps 10 and 11: `service --kind ad-hoc`,
  and the unsigned package from a dev build's installer, expanded and read.
- `platform/ci/guards/release-signing.test.ts`: both signing jobs in `app-store` with the
  kind's secrets alone, seven checkouts, `--signed` and never `--dev` in the release, the
  package attested, the notes; `platform/ci/kit/layers.ts`: the build's and the app's names.
- Tests: `desktop/runner/release.test.ts`, `helper.test.ts`, `system.test.ts`,
  `desktop/guards/sign-app.test.ts` (the package's signer, beside the app's).
- `docs/host-actions.md`: the Installer certificate, exported with the Application one.

Review of #6182 (blocked at `37b6e2b33`), each fixed here with a test that failed first
(mutations F below): `fetchRelease`'s `system` had only a test's caller, so it is required and
`main.ts` passes the `nodeSystem()` it uses for `acceptedSigning`; `signedService` fails the
install on every outcome but `requires-approval`; the helper bounds and times its peer checks;
the package's signer checks the Installer identity's team; the service bundle is renamed.

Review of #6182 at `4b1686684` (blocked): the tool's `unregister`, which only the package check
called, is gone (§4); the `mac.mjs` comment says the keychain holds both identities; the
bound test reads how each connection closed from the helper's own record (its
`closed a client unchecked` and `did not answer within … (SIGKILL)` lines), not from elapsed
time (mutations F6 and F7 below); and a packaged app refuses remote debugging (§8), a rule the
next review's replaced with the refusal of any argument.

Review of #6182 at `1dc6f0047` (blocked): refusing two switches left the others that hand the
app to a caller's program (`--renderer-cmd-prefix` …), so a packaged app now takes no argument
at all (§8; F8, F9); the helper says a check's deadline only when it killed the check, else the
signal the tool ended by (F10); `launch` sees the page's script run by its first view; the
bound test drops a line that could not fail.

Review of #6182 at `b49077e41` (blocked): a start of the binary as a utility process never
reaches the app's refusal of arguments, so the binary is signed to start with launchd alone as
its parent, and the service is built for the macOS that enforces it (§8, research §6; F11);
the package check opens the app by `open`, reads the constraint from the signature, and sees
any other start refused where SIP is on (not on the hosted Macs: a first run there hung,
the binary started by the check's own process, since SIP off enforces no constraint). `arguments.ts`
says the packaged app needs no argument and names its one read, `--ozone-platform`.
`as-node-off`'s mark is now made by its script at run time, so the refusal, which says the
arguments, no longer reads as the script run (CI's first run on `b49077e41`).

Found in building: Node stops reading a socket it hands a child as a `stdio` stream, and
attaching a listener does not start it again, so the helper resumes the socket once the check
passes and its listener is on (`helper.ts`); without it a checked client is never answered
(mutation H2 below).

On both hosted Macs, ad hoc (the package check at `a25b69b46`): the tool compiled and signed;
`peer` took Node's own release under its Team ID (`HX7739G8FX`) and by its identifier
(`satisfied`), and refused it under another team and an ad-hoc copy of it under Node's
(`-67050`, "code failed to satisfy specified code requirement(s)"); `register` answered
`requires-approval` (exit 2) and `unregister` 0 (the verb since removed, review at
`4b1686684`); the unsigned package expanded to the
release's installer and an executable `postinstall`. The first run had asserted `status`
`not-registered` before any register; macOS said `not-found`, so the check now registers.

Not run here: Electron (`test:app`), the service tool's compile, and every `codesign`,
`pkgbuild` and `SMAppService` call, which need a Mac; the package check (steps 10, 11) runs them
on this branch's pull request on both hosted Macs, ad hoc. The Developer ID half runs first in
the first signed release (Owed).

### Mutations, each run once and restored

F is the reviews' fixes, against the test named. R is `release.ts`, `verify.ts`,
`build-release.mjs` or `check-release.mjs` against
`desktop/runner/release.test.ts`; H is the helper against `helper.test.ts`; S is `system.ts`
against `system.test.ts`; M is `sign-app.mjs` or `sign-install.mjs` against
`desktop/guards/sign-app.test.ts`; G is the release workflow against
`ci/guards/release-signing.test.ts`.

| Mutation | The test that fails |
|---|---|
| R1 `team` not checked | "names each Mac's code with its signature's kind" |
| R2 a file's `signing` not checked | the same |
| R3 the two files' kinds not compared | the same |
| R4 an unaccepted kind installed | "is installed on a Mac only where its kind is one the installer accepts" |
| R5 another Mac's code fetched | "fetches a Mac's code on that Mac alone" |
| R6 a build without `--signed` | "builds no release without each Mac's code signed Developer ID" |
| R7 an ad-hoc build without `--dev` | the same |
| R8 two Macs' teams not compared | the same |
| R9 the package not required | "checks a manifest of the version given" |
| R10 the kinds read without `macSigning` | the same |
| H1 a refused client served | "hands the check the connection itself" |
| H2 the socket not resumed | the same (no answer in time) |
| H3 the check not handed the socket | the same |
| S1 any Team ID taken | "requires Developer ID code of the install's team" |
| S2 a Developer ID install without its bundle | "… holds no Developer ID install without both" |
| S3 the daemon's `daemon` argument dropped | "registers its daemon from the service bundle" |
| M1 a signature with no Team ID taken | "refuses a Developer ID signature that names no Team ID" |
| M2 a service bundle with no tool signed | the same |
| M3 the service bundle not notarized | "signs with the certificate in a keychain of its own" |
| M4 the runtime not the app's Node | the same |
| M5 a certificate with no Installer identity | "refuses a certificate holding no Installer identity" |
| M6 the package's secrets not read | "refuses a Developer ID package missing any secret" |
| M7 the package not assessed | "refuses a certificate holding no Installer identity" |
| M8 the package not notarized | "signs with the certificate's Installer identity" |
| G1 `build` without `--signed` | "is built before it is attested" |
| G2 `attest` not needing `sign-install` | the same |
| G3 a third secret in `sign-install` | "packages, signs Developer ID and checks the app" |
| G4 `sign-install` in `production` | "… the signing jobs alone take their kind's environment" |
| F1 `main.ts` not passing `system` | `npm run typecheck` (TS2345 at `main.ts`) |
| F2a any register outcome taken | `signed-service.test.ts` "fails the install on any other register outcome", "… when the user's session or sudo refuses the tool" |
| F2b the restart's failure ignored | "fails the install when an enabled daemon is not restarted" |
| F2c a loaded legacy job's bootout failure ignored | "stops a loaded legacy daemon before it registers, failing the install if it can't" |
| F3a no bound on a user's checks | `helper.test.ts` "runs a few checks of a user's at once" |
| F3b no deadline on a check | the same (the class's timeout, the check never ending) |
| F4a the Installer identity's team not compared | `sign-app.test.ts` "refuses a certificate whose Installer identity is another team's" |
| F4b a release naming no team taken | the same |
| F5a the bundle named `TinyAssets Helper.app` | "is none of Electron's own helper apps'" |
| F5b the check job opening the old zip name | `release-signing.test.ts` "packages, signs Developer ID and checks the app" |
| F6 no bound on a user's checks, read by record | `helper.test.ts` "runs a few checks of a user's at once" (18 unchecked closes expected, 0 seen) |
| F7 no deadline on a check, read by record | the same (the class's timeout) |
| F8 only `--remote-debugging…` refused, as at `1dc6f0047` | `security.test.ts` "is refused with … any argument …", for `--renderer-cmd-prefix`, `-e`, `--` and a plain argument |
| F9 a run from this tree refused too | `security.test.ts` "is refused with …", each case |
| F10 any signal said as the deadline | `helper.test.ts` "refuses a client whose check crashes, saying the signal it ended by" |
| F11 the app's binary signed with no launch constraint | `sign-app.test.ts` "signs the app's own binary, as ad-hoc / developer-id, to start with launchd alone as its parent" |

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
  app re-signed ad hoc is refused by the helper; and, SIP on, `packaged.mjs launch` on the
  installed app, seeing its binary's start from a Terminal process refused (research §6).
- [ ] A launchd start of the app's binary as a utility process (`open --args --type=utility`,
  or a launch agent of the user's) passes its launch constraint (research §6). Its script
  arrives only from a process that registered the Mojo rendezvous name for launchd's pid in
  the user's launchd domain, which this pull request cannot rule out on a hosted Mac without
  writing that server. Close it by Chromium's own check of the rendezvous server's signature
  (`MachPortRendezvousValidatePeerRequirements` enforced, by Electron's switch or its
  default) or by the helper taking only the app's browser process, then add the start to
  `launch`'s refused ones: `untangle/device-install-client-process`.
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
- [L1] Apple, "Defining launch environment and library constraints" (read 2026-12-26):
  https://developer.apple.com/documentation/security/defining-launch-environment-and-library-constraints
- [L2] Apple Developer Forums 759443, launch constraints for a third-party app (DTS):
  https://developer.apple.com/forums/thread/759443
- [L3] Csaba Fitzl, "Launch constraints deep dive":
  https://theevilbit.github.io/posts/launch_constraints_deep_dive
- [L4] Chromium, `base/apple/mach_port_rendezvous_mac.h` (the server's requirement, and
  `MachPortRendezvousValidatePeerRequirements` off by default):
  https://chromium.googlesource.com/chromium/src.git/+/main/base/apple/mach_port_rendezvous_mac.cc
- [L5] Apple Developer Forums 782026, "Launch Constraint, SIP and legacy launchd plist" (a
  developer reports constraints unenforced with SIP off, as the hosted Macs showed):
  https://developer.apple.com/forums/thread/782026
- [C1] Community reports of `register` from a package's `postinstall` (not Apple's): Apple
  Developer Forums 729536 and 748124, and reportmate-client-mac issue 156:
  https://github.com/reportmate/reportmate-client-mac/issues/156
- [C2] installer-dev list, "Run flat package postscript as root" (2012):
  https://lists.apple.com/archives/installer-dev/2012/Aug/msg00049.html
