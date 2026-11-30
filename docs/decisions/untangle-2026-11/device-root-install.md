# device-root-install: research and design (2026-11-30)

`untangle/device-root-install` is `device-hooks.md`'s open line:

> The engines (each CLI under `engines/`), the Node the hooks run on, and the desktop app's own
> files (its runner among them, which writes the hook program and checks its digest) installed
> under a root-owned path by one OS prompt, so no agent's shell changes them for a later start
> (§3's limit).

It closes `device-hooks.md` §3's limit. On a device every process is the user's. So a run the
owner's rules let write files or run commands, or a run with no rules, can change the code a
later ruled run trusts: the CLI under `engines/`, the Node its hooks run on (the app's own
binary), or the app and its runner. The next start then runs that code, with the owner's rules
on file writes and on shell commands no longer held, though the device still reports them held.

This file is the research step (Fact 14), and the design chosen from it. The coordinator
approved the design on 2026-11-30, helper-anchored identity included: without it, root
ownership protects the files but not what speaks for the device.

## Research (Fact 14), every source read 2026-11-30

### 1. What a later ruled run trusts today

A ruled run at a device trusts five things, all under the user's data folder
(`desktop/runner/layout.ts`: `~/Library/Application Support/TinyAssets`, or
`$XDG_DATA_HOME/tinyassets`, 0700, the user's own):

| What | Where now | Who can change it |
|---|---|---|
| the engine's CLI | `engines/` | any process of the user's |
| the hooks' Node | the app's own binary (Electron as Node) | wherever the user installed the app: a drag to `/Applications` leaves it the user's |
| the runner and the hook program | the app's bundle; the hook program is written to the layout and its digest checked before each start | the app's: as above. The digest check is the runner's own, so a changed runner skips it |
| the device's identity | the device key in the OS keychain (#5882) | read by the app; on Windows (DPAPI) and Linux (the secret service), any process of the user's can read a per-user secret |
| the report the device sends (`parent_tier`, `hooks`) | written by the runner | a changed runner writes what it likes |

The fence (`desktop/runner/fence.ts`) holds within a run, and the record rewrites its own files
in the engine home at every start (`cli.files`, `runFiles`). Neither reaches code the next
start loads. That is the limit.

### 2. A root-owned copy is not enough by itself

A root-owned file can't be changed by the user's processes. But the user's processes choose
what to launch, and they can swap a path whose parent they can write:

- On macOS, `/Applications` is writable by the `admin` group, and most Mac users are admins. An
  agent can rename a root-owned `TinyAssets.app` there and drop its own app in its place. That
  app does not run our checks: it just reports the tier held.
- macOS 13's "App Management" protection is meant to stop one app changing another's bundle,
  but it has been bypassed (Jeff Johnson, 2023 [A3]), and Apple documents no rule for children
  of the same team. It is not a boundary to build on.
- The same holds for a shortcut, a launcher or a login item the user owns, on every system.

So the copy must be root-owned **and** what speaks for the device must be bound to it: a
replaced launcher must not be able to report as the device. The design below anchors the
device's identity in a privileged helper. The helper speaks only for a client it has verified
as the installed copy.

### 3. macOS

- **Where the code lives:** `/Library/Application Support/TinyAssets/`, `root:wheel`, 0755,
  every file 0644 or 0755. Apple's own sample installs its app and helper there with a `.pkg`
  [A1]. The app bundle, its Node, the runner, the hook program and each engine's CLI live there,
  not in `/Applications`, whose `admin` group write is §2's swap.
- **One admin prompt:** a Developer ID-signed, notarized installer package (`.pkg`). The
  macOS Installer asks for an administrator's password once and installs root-owned files.
  Gatekeeper evaluates the package's Developer ID Installer certificate when it is run [A2].
- **The privileged helper:** a launch daemon by `SMAppService.daemon(plistName:)` (macOS 13
  and later). Its property list must be in the app's own `Contents/Library/LaunchDaemons`
  [A1]. Apple's reason for this is the point here: the plist sits "in a fully codesigned app
  bundle that neither the system nor a third party can modify without breaking the code
  signature" [A1].
  - **The approval step:** a registered daemon may report `requiresApproval`: "the user needs
    to take action in System Settings before the service is eligible to run", and a user can
    revoke it there later [A1]. So on macOS the install is the installer's admin password plus
    this one approval in System Settings > Login Items. The app opens that pane and says why.
  - **The alternative**, weighed in §11: a classic `/Library/LaunchDaemons` plist written by
    the `.pkg`.
- **The app's own code:** Electron's fuses `onlyLoadAppFromAsar` and
  `embeddedAsarIntegrityValidation` (macOS and Windows) make the app load only its `app.asar`,
  checked against the hash in its signed bundle: "it is impossible to load non-validated code"
  [E1]. `runAsNode` stays on, because the hooks run on the app's binary as Node
  (`ELECTRON_RUN_AS_NODE`).
- **Updates without a user-writable stage:** Electron's Squirrel.Mac updates in place through
  its `ShipIt` helper, from a cache the user can write. That is the staging a later start would
  trust, so it is not used. The daemon fetches an update itself into a root-owned staging
  folder (`…/TinyAssets/.staging`, 0700 root). It checks the update's code signature against
  the release's Team ID and notarization, then swaps it in by rename within the root-owned
  folder. Firefox's elevated updater is the same pattern: its helper "will only work if it is
  signed by the Mozilla release signing certificate" [A4].
- **What needs Apple signing:** every macOS step but dev runs:
  - the Developer ID Application certificate (the app, its daemon, the hardened runtime);
  - the Developer ID Installer certificate (the `.pkg`);
  - notarization.

  `SMAppService` requires a signed app with a Team ID. Developer ID certificates are created by
  the Account Holder [A2]. The Apple Developer Program membership itself is active (checked
  2026-09-03, `docs/ops/mobile-launch-handoff.md`), so **no new spending**. What remains is
  the founder's: create the two certificates, and store them with a notarization key (an App
  Store Connect API key) in the `production` environment.

### 4. Windows (built by `untangle/device-windows`, which today refuses a Windows device)

- **Where the code lives:** `%ProgramFiles%\TinyAssets\`. Program Files is "accessible to
  other users of the computer", so Windows "require[s] the display of UAC prompts for
  credentials" to install there [W2], and only administrators and the system write it.
- **One admin prompt:** a per-machine MSI (`ALLUSERS=1`, "the per-machine installation
  context"; with UAC, a per-machine install proceeds "only if Admin credentials are provided to
  the UAC dialog box" [W1]). It writes the same five things under Program Files.
- **The privileged helper:** a Windows service (LocalSystem), installed by the MSI
  (`ServiceInstall`, which only a per-machine package may carry [W2]). It holds the device key
  under a machine-scope key protected for SYSTEM alone, since per-user DPAPI is open to every
  process of the user's. It updates by the same verified, root-owned staging, checking each
  update's Authenticode signature (`WinVerifyTrust`) against the release's identity.
- **What needs Windows signing:** the MSI, the app, the service and each update, by an
  Authenticode identity (Azure Artifact Signing, or an OV or EV certificate,
  `desktop-app.md` [E3]). **Outstanding founder ask:** a signing identity. Azure Artifact
  Signing is a monthly subscription, so it is spending; `docs/host-actions.md`'s "Signed desktop
  updates" row is the same identity, there as `DESKTOP_WIN_CSC_LINK`.

### 5. Linux (a supported device system today)

- **Where the code lives:** `/opt/tinyassets/`, `root:root` 0755, by the distribution's own
  package (`.deb`; `sudo` or the software center's polkit prompt), or by `pkexec` from the app.
- **The privileged helper:** a systemd system service, holding the device key in a root-only
  file (0600 root) and updating by the same verified staging. It verifies a client by the
  socket's peer credentials and `/proc/<pid>/exe` resolving under `/opt/tinyassets`.
- **No OS code signature** binds a process to a publisher, so the helper's client check is the
  executable's path and that path's root-owned chain. That holds: a process of the user's can't
  make a root-owned executable run its code. But Linux has no notarization and no Gatekeeper,
  so the first install's trust is the package's own, its repository signature optional (§10 of
  `device-shell.md`). **No signing ask.**

### 6. How a start proves it launches the root-owned copy

At each run's start the runner, itself launched by the helper from the install (§7), checks
every file it will launch or have the CLI load: the CLI's entry, the Node binary (the app's)
and the hook program. For each it checks:

1. **The real path** (`realpath`, taken once) is under the install root.
2. **Every component from `/` to the file is root-owned**, and writable by no one but root.
   On macOS, a group of `wheel` or `admin` with no group write is allowed; on Windows the
   owner is SYSTEM, TrustedInstaller or Administrators, with no write ACE for the user or for
   Users. So no user-writable parent can swap it, and no link the user owns redirects it.
3. **Its content matches the pin.**
   - At install and update, the helper verifies each engine's package tarball against the
     record's lockfile integrity (`sources/locks/…`, already how `pinned()` checks the probe's
     CLI) and the app's signature. It writes a manifest of each installed file's SHA-256 into
     the install, root-owned.
   - At each start the runner hashes the CLI's entry, the hook program and the Node binary
     against that manifest. A whole-tree hash each start is not needed: the tree is root-owned
     (check 2), and the manifest pins the files the run executes first.
   - On macOS it also checks the app's code signature against the Team ID (`codesign --verify
     --strict -R`, the requirement in the install).

**What `parent_tier` reports.** An engine is named in `parent_tier` only when every check
passes for it, and when the report comes from the helper (§7). A missing or tampered install,
a daemon not yet approved (macOS `requiresApproval`), or a failed check names no engine. Then
`placesAt` holds no kind there (#5894: a placement with a tier holds nothing without it), and
every ruled or hooked run goes to the sandbox. That is the fail-safe direction. `file_write`
and the agent's own hooks are held by the same placement, so they follow it there too, closing
the limit for every kind, not only `shell`. The report gains a field naming why (`install`:
`missing`, `declined`, `approval`, `tampered`), so the app can say it in words.

### 7. The anchor: the helper speaks for the device

The privileged helper (the daemon, service or system service) holds the device's key, so no
process of the user's can read it. It does three things:

- **It signs the device's link and report** (the device door), so only it can report
  `parent_tier`.
- **It starts each run's runner, as the user**, from the install. On macOS and Linux it spawns
  with the user's uid and gid; on Windows it creates the process with the user's token. So
  every run is still the user's own (ADR-040, `device-runner.md` §3). Before it starts the
  runner, it checks §6's chain for the runner itself.
- **The app it serves:** the user's app talks to it over XPC, a named pipe, or a Unix socket.
  The helper verifies the client:
  - on macOS, by the connection's audit token and the client's code signature (the Team ID);
  - on Windows, by the pipe client's image path under Program Files and its Authenticode
    signature;
  - on Linux, by the peer's executable path in the root-owned install.

  A swapped app (§2) can't get a run started or a report signed.

The keychain-held device key (#5882) moves into the helper. On macOS it could stay in the
data-protection keychain with an access group bound to the Team ID. But on Windows and Linux a
per-user store is open to every process of the user's, so one shape for all three systems
keeps it in the helper. The app keeps the owner's own sign-in (the platform session), which is
not the device's authority.

### 8. What stays user-writable, and why that is safe

- **The engine home** (`homes/`), **the run folders** (`runs/`), **the workspace, state and
  sync** stay in the user's data folder, 0700, the user's. Nothing there is code a start
  launches:
  - the record rewrites what it owns in the engine home at every start (`runFiles`: the
    settings pin, the global git config, the MCP file);
  - the narrowed sources ignore everything else there;
  - the run's own system folder is written fresh by the runner at each start (the agent's
    plugin copies, its hooks' lists);
  - the device's fence watches each of these within a run.
- **The agent's own files** are data the agent may edit by the owner's rules. Their hooks run
  through the root-owned hook program, and their skills are refused if they name hooks (#5896).

### 9. If the owner declines

- The device still takes runs with no rules and no hooks: nothing there was ever held, and
  nothing changes for them.
- Every ruled or hooked run goes to the sandbox, `file_write` included, because the device
  names no engine in `parent_tier` (§6). Today's device holds `file_write` without the install;
  after this lane it holds it only with the install, since the limit applies to it as much.
- **How the app says it:** the desktop window's rules paragraph becomes, while declined: "Your
  rules aren't held on this computer, so runs with rules or hooks go to your sandbox. Install
  the protected copy to hold them here", with an Install button that runs the installer again.
  The web app's Your computers row says the same, from the report's `install` field. Nothing
  asks again on its own (no "always allow", no repeated prompt; `device-managed-settings.md`
  §4, the founder).

### 10. Updates

- **CLI pin bumps ride the app's own signed update.** The record that pins each CLI (version
  and lockfile integrity) is compiled into the runner, which is inside the signed app. So the
  helper installs exactly the CLI the signed update's record names, verifying the tarball's
  integrity against that record before unpacking it into the install. No pin reaches the
  helper from the user's app, an unauthenticated channel a swapped app could feed.
- **App updates:** the helper polls the release feed, fetches into its root-owned staging,
  verifies (macOS code signature and notarization against the Team ID; Windows Authenticode;
  Linux the release's published digest, fetched over TLS from the release page), and swaps by
  rename. A failed check leaves the installed copy as it was, and the report as it was.
- **No user-writable staging is trusted.** The helper never installs from a path the user's
  app hands it.

### 11. `SMAppService` or a legacy launch daemon (macOS)

| | `SMAppService.daemon` | a plist the `.pkg` writes to `/Library/LaunchDaemons` |
|---|---|---|
| Admin prompts | two. The installer's password, then an admin's approval in System Settings > Login Items: "the system won't bootstrap the LaunchDaemon until an admin approves the LaunchDaemon" [A1, `register()`]. The app opens that pane itself (`openSystemSettingsLoginItems()` [A1]) | one, the installer's. Background Task Management (macOS 13 and later) lists it in Login Items and notifies the user, who can turn it off there. Community reports say no approval is asked, but no Apple page states it, so it is unprobed |
| Turned off later by the user | yes, in Login Items (`requiresApproval` again [A1]) | yes, in the same pane |
| Where the plist lives | in the signed app bundle, so it can't be changed "without breaking the code signature" [A1] | root-owned, in `/Library/LaunchDaemons` |
| Future-proofing | Apple's current API since macOS 13; its predecessor `SMJobBless` is deprecated in macOS 13.0 [A1]. macOS 26 prompts for "background tasks that remain active after a user quits the app" [A5], and an `SMAppService` item is what that prompt and an MDM's pre-approval (`TeamIdentifier` rules [A5]) are built for | not deprecated, but outside the framework Apple steers to. How macOS 26's prompt treats it is undocumented |

**Chosen: `SMAppService`.** Its cost is one more admin authentication at install, in a pane the
app opens and explains. That is a real step, but a small one. In return it keeps the plist in the
signed bundle and stays on the framework macOS 26's background-task prompt and MDM approval are
built around. The tamper argument is weaker here than Apple's general case, since our install
root is root-owned either way. The legacy plist stays the fallback if the approval step proves
a real obstacle in the founder's first install. Slice 2 probes both on a dev Mac, so the choice
rests on what macOS actually shows, not only on documents.

## The design chosen

1. **A privileged helper per system is the device's anchor:** a launch daemon by
   `SMAppService` (macOS), a LocalSystem service (Windows), a systemd system service (Linux).
   It holds the device key, signs the device's report, starts each runner as the user from the
   install, serves only a verified client, and installs and updates.
2. **One install root, root-owned:** `/Library/Application Support/TinyAssets/`,
   `%ProgramFiles%\TinyAssets\`, `/opt/tinyassets/`. It holds the app (Electron fuses: asar
   only, asar integrity), its Node, the runner, the hook program, each engine's CLI, and a
   root-owned manifest of their digests.
3. **One admin prompt** to install: a signed, notarized `.pkg` (macOS, plus the daemon's one
   approval in System Settings), a per-machine MSI (Windows), the distribution's package or
   `pkexec` (Linux).
4. **Each start proves the copy** (§6: real path, root-owned chain, digest against the
   manifest, macOS code signature). Only then does the helper's report name the engine in
   `parent_tier`, so a missing, declined, unapproved or tampered install sends every ruled or
   hooked run to the sandbox. The report says why (`install`).
5. **Updates only through the helper**, from root-owned staging, signature-checked, with CLI
   pins taken from the signed app's own record.
6. **Declining** keeps unruled runs on the device and moves the rest to the sandbox. The app
   says so and offers the installer again.

**The build (the coordinator's order, 2026-11-30): each slice its own PR from main, none
stacked.**

1. **Slice 1: Linux end to end, and the parts of macOS that need no signing.**
   - The install root, the manifest and the start proof.
   - The helper as a systemd system service: the key moved into it, the link and report
     signed by it, the runner started by it, and the client checked by peer credentials.
   - The report's `install` field.
   - The fail-safe flip: with no proven install, no `parent_tier`, so every ruled or hooked
     run goes to the sandbox, `file_write` included.
   - The app's and the web app's words, and the installer offer.

   The flip ships with the Linux install, never ahead of it. It is proven in CI's root tier:
   install, then tamper with each component in turn (a swapped launcher, a user-writable parent,
   a digest mismatch, a file not root's), and each must fail safe.
2. **Slice 2: macOS.**
   - The `SMAppService` daemon, the XPC Team ID check, the `.pkg` and notarization.
   - What needs the Developer ID certificates waits on the founder: signing the app, the
     daemon and the `.pkg`; notarizing them; and `SMAppService`, which needs a signed app with a
     Team ID. The rest is built and tested in dev mode: the install root, the start proof and
     the helper's protocol.
3. **Windows** goes with `untangle/device-windows`.

**Owed, honestly:** until this ships, `device-hooks.md` §3's limit stands for every kind a
device holds.

## Slice 1, as built (Linux)

- **The install** (`platform/desktop/install/`): `/opt/tinyassets` holds this Node
  (`runtime/node`), the helper and the helped runner (`lib/`), and each engine from its lock
  (`engines/`, `npm ci` after `lock_sha256`). Every path is root's, with no group or other
  write and no setuid or setgid bit, and `manifest.json` pins each file. The app offers it by
  `pkexec`, then restarts. Electron's own files are not in it yet: no run starts them.
- **The proof** (`install/proof.ts`) is §6's checks plus two:
  - a link's file is pinned where it leads (an engine's entry is a link in its
    `node_modules/.bin`);
  - Linux's Yama `ptrace_scope` must be 1 or more, or the state is `unprotected`, since at 0
    any process of the user's could reach into the runner.

  The states are `proven`, `missing`, `tampered` and `unprotected`, against §6's
  `declined`/`approval`: Linux has no daemon to approve, and a decline leaves no install
  (`missing`).
- **The helper** (`helper/`, `tinyassets-helper.service`) keeps each user's key root-only. It
  proves the install at each runner start, and starts the runner as the user only from a
  `proven` install: from any other, no runner starts and no call carries the key. It holds the
  link itself. The runner holds neither key nor link (`runner/relay.ts`):
  - the runner's pipe to the helper closes at every exec, which the runner checks at its start;
  - the runner's doors calls come up that pipe with a stand-in, and the helper puts the key in
    only for the device's own calls, read from the parsed URL: its report (`POST`, no query)
    and the egress host's run doors. It follows no redirect;
  - the helper vouches for the report: the install state is its own proof;
  - the owner's object holds the same rule again (`owner/src/reports.ts`), and a report that
    names no state counts as `missing`.
- **The client check** is the kernel's, by uid: each user's socket is theirs, 0600, in a folder
  only root writes. §7's check of the client's executable waits for Electron's own files in
  the install. Until then, nothing a client asks reads the key or speaks for the device.
- **Shown in CI's root tier** (`desktop/test/root.mjs`, in the desktop app's leg), with Claude
  Code installed from its lock:
  - **the built runner** answers the link's check with its real report, which the doors get
    vouched for and keyed; a shell re-exec'd by its child can neither read nor write its pipe;
  - **a stand-in runner** on the proven install tries seven calls with the key's stand-in, and
    only the device's own report goes on: not its path with a query, another method, another
    path on either host, or another origin;
  - **each tamper**, tried in turn, starts no runner and makes no call with the key:
    - a user-writable folder in the install or above it;
    - a changed runner, or a changed engine entry;
    - a file the user owns, or one that is setuid;
    - the install swapped for a copy the user owns;
    - a link out of the install;
    - ptrace scope 0;
    - the manifest gone.

  In every trial, the key reaches no process of the user's, and another user's connection is
  refused.

## Founder asks (each the founder's: spending, signing identities, outward acts; Fact 4)

1. **macOS (no spending; membership active):** create a Developer ID Application certificate
   and a Developer ID Installer certificate (Account Holder only [A2]), and an App Store Connect
   API key for notarization. Then store all three in the `production` environment. Without them,
   only a dev run works: a dev run can test the install root and the checks, but not
   `SMAppService` or Gatekeeper.
2. **Windows (spending):** an Authenticode signing identity, by Azure Artifact Signing (a
   monthly subscription) or an OV or EV certificate. It is the same identity
   `docs/host-actions.md`'s "Signed desktop updates" row awaits. Needed only when
   `untangle/device-windows` builds.
3. **Linux:** none. A signed package repository is optional.

## Sources

- [A1] Apple, `SMAppService`, `daemon(plistName:)`, `SMAppService.Status.requiresApproval`,
  and "Updating your app package installer to use the new Service Management API":
  https://developer.apple.com/documentation/servicemanagement/smappservice (read 2026-11-30
  through the documentation's JSON)
- [A2] Apple, Developer ID: https://developer.apple.com/developer-id/ and
  https://developer.apple.com/support/developer-id/ (read 2026-11-30)
- [A3] Jeff Johnson's App Management bypass, via https://mjtsai.com/blog/2023/08/21/bypassing-app-management-with-textedit
  and https://www.theregister.com/2023/08/22/apple_macos_app_management/ (read 2026-11-30)
- [A4] Mozilla, macOS elevated update:
  https://firefox-source-docs.mozilla.org/toolkit/mozapps/update/docs/MacElevatedUpdate.html
  (read 2026-11-30)
- [A5] Apple Platform Deployment, "Manage login items and background tasks on Mac":
  https://support.apple.com/guide/deployment/depdca572563/web (read 2026-11-30)
- [E1] Electron, fuses: https://www.electronjs.org/docs/latest/tutorial/fuses (read 2026-11-30)
- [W1] Microsoft, `ALLUSERS`: https://learn.microsoft.com/en-us/windows/win32/msi/allusers
  (read 2026-11-30)
- [W2] Microsoft, single package authoring:
  https://learn.microsoft.com/en-us/windows/win32/msi/single-package-authoring (read
  2026-11-30)
- `desktop-app.md` [E3] (Windows signing options), `device-shell.md` §10 (signing),
  `device-managed-settings.md` §4 (the earlier admin-install sketch, which this replaces).
