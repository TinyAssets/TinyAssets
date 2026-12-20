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
  (`ELECTRON_RUN_AS_NODE`). Corrected: it is off since `untangle/device-node`
  (`device-node.md`), the hooks on the release's pinned Node the app carries.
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
   - Researched again after slice 1's review: a dev path first, without the certificates, and
     its order after §12 and §13 (§14).
3. **Windows** goes with `untangle/device-windows`.

**Owed, honestly:** until this ships, `device-hooks.md` §3's limit stands for every kind a
device holds.

## Slice 1, as built (Linux)

- **The install** (`platform/desktop/install/`; §13 replaced where it installs from: the
  `--runtime`, `installer.sh` and `pkexec` routes below are gone). `/opt/tinyassets` holds:
  - its Node (`runtime/node`): the official release pinned by SHA-256 in `install/runtime.ts`,
    fetched from nodejs.org and checked, so a desktop with no Node of its own installs too.
    It is fetched under root's own folder (the helper's state, never `TMPDIR`) and unpacked
    from memory. `--runtime` names another;
  - the helper and the helped runner (`lib/`);
  - each engine from its lock (`engines/`, after `lock_sha256`; since
    `engine-install-one.md` by the core's install, with no npm and no script).

  Every path is root's, with no group or other write and no setuid or setgid bit, and
  `manifest.json` pins each file. The app offers it by `pkexec`, then restarts. Electron's own
  files are not in it yet: no run starts them.
  - **One entry, one environment:** the installer runs only through `out/installer.sh`, from
    the app by `pkexec` or by hand with plain `sudo`.
    - The entry starts it with `env -i`. Of the caller's variables, only who asked and the
      proxy and its certificates pass. So nothing a `sudo -E` carries runs as root:
      `NODE_OPTIONS`, `TAR_OPTIONS`, `XZ_DEFAULTS`, npm's settings.
    - The installer refuses any variable the entry never sets.
    - Every process it and the helper start runs on `rootEnv` (`install/system.ts`), never
      `process.env`, which a desktop guard holds.
  - **A departure the review found:** the installer takes its payload from the user's app
    copy, against §10. That includes the bundles, the records and locks, and the Node pin
    itself. So a proven install is only as sound as this app's files were when it was
    installed, and the window says so. §13 is the design that replaces it.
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

## Review round 1: designs before building (Fact 14)

Review 6120693968 found two shapes wrong in slice 1 as built, not only patches. These are the
designs, researched 2026-11-30, for approval before building. (1) and (4) of that review are
fixed in slice 1 (above).

### 12. Who may say `proven`: the helper's own identity

**The fault.** The helper speaks for the device with the bearer key the app was handed at
pairing. That key was in a process of the user's (the keychain, the app) before the install, so
any earlier copy can still post a report naming `install: proven` and a tier, and the doors
can't tell it from the helper's (§7 said the helper *signs* the report).

**The design:**
- **A keypair made in the helper.** At its first start, the helper makes an Ed25519 keypair.
  The private key is written root-only (`/var/lib/tinyassets/identity`, 0600 in a 0700
  folder) and never leaves root; the helper answers its public key in `status`.
- **The helper claims the device itself, bound to that key.** The pairing stays RFC 8628's,
  asked by the app on the owner's token, but with two new fields: `helper_key` (the public key)
  and, for a computer already paired, `replaces` (its device id).
  - The owner approves it in their own session, as today. The approval page says it is the
    protected copy, and which device it replaces.
  - The helper, not the app, polls the token door. Each poll carries an Ed25519 signature
    over the device code and the doors' origin, by the private key. The object checks it
    against the pairing's `helper_key` before it hands out a key. So a process that copied the
    device code (it passes through the app) can't claim it: only the helper can.
  - The doors mint the bearer key as today. It reaches only the helper.
- **The old key is revoked at the claim.** With `replaces`, the claim's unit deletes the old
  device's row by the revoke path (its live runs settled `unknown`, its socket closed
  `revoked`), and the doors delete its directory entry. Every copy of the old key then opens
  nothing: no link, so no runs, ruled or not.
- **Proven only from the helper's signature.** The helper signs each report:
  - **what it signs:** `"ta-device-report\n" + device_id + "\n" + epoch + "\n" + sha256(body)`;
  - **where the signature goes:** a header beside the bearer key.

  The object trusts `install` and `parent_tier` only when the device's row holds a
  `helper_key` and the signature verifies against it (Workers' `crypto.subtle` verifies
  Ed25519 [C1]). Any other report counts as `missing` with no tier, which is the rule slice 1
  already enforces for a report naming no state.

  The bearer key alone is not enough, even though only root holds it: it crosses the network at
  every call, so a TLS-intercepting proxy or a doors log could capture it. The private key
  never crosses it. Replay is bounded by the epoch, since a report answers only the check of
  its own attach.
- **Binding to the right owner.** The pairing is asked on the owner's own token and approved
  in their own session, as now. A process of the user's could still pair the helper to a
  different account, by asking with that account's token and approving there. That gains it
  nothing it lacks: it already runs as the user, and the helper then holds no key of this
  owner's. The replaced device's owner sees it unpaired.
- **A device paired before this ships.** Its row has no `helper_key`, so its reports count as
  `missing`: it takes unruled runs as today, and ruled ones go to the sandbox. Installing the
  helper makes the claim with `replaces`. Once the owner approves, the old key is revoked and
  the app forgets its copy. Until then, nothing changes. The app no longer hands the helper a
  device (`main.ts`'s migration and the helper's `pair` request go).
- **What the doors and the owner change:**
  - **Contract:**
    - `devicePair` takes `helper_key` and `replaces`;
    - the token poll takes `signature`;
    - the report gains its signature header.
  - **Owner object:** one new migration (the schema's migrations are frozen and only
    appended), which adds
    - `helper_key` to `devices`;
    - `helper_key` and `replaces` to `device_pairings`;
    - both change-log triggers re-made with the new column.

    The restore's row images take the column. No data migration: a `NULL` `helper_key` is
    "not helper-held".
  - **Doors:** the token door passes the signature through. A claim that replaces also
    deletes the old key's directory entry.
  - **Owner app:** the approval names the protected copy and the device it replaces.
- **Size:** the object and doors parts are one PR of their own (`untangle/device-helper-identity`),
  ahead of the helper's side, so it lands with the doors ready.

**§12, as built** (`untangle/device-helper-identity`):
- **One PR, both sides.** The object, the doors and the helper landed together: the root
  trials drive the real helper's claim and signed report against stand-in doors, and the
  owner's and doors' tests drive the real object, so neither side waits on the other.
- **The key lives in its own table, not a column.** Migration 42 makes `device_helpers`
  (`key_id`, `helper_key`), unexported, and adds `helper_key` and `replaces` to
  `device_pairings`, unexported too. So it names no exported table: no trigger is re-made, the
  export's shape is unchanged, and a generation from schema 41 still comes forward
  (`FORWARD` 42 is null). A restore revokes every device anyway, so a helper's key needs no
  export.
- **The proof is over the pairing's own hash.** The helper signs `claimMessage` over the hash
  the object keeps of the device code (`routing-mac.ts` `heldTokenHash`), not over a digest
  the doors compute and hand on. So the object checks the proof against its own pairing row,
  and nothing between the helper and the object can point a proof at another pairing.
- **The report's signature:** the doors read the body's text, hash it, and hand the object
  `signed` (`signature`, `body_sha256`), refusing a body that names `signed` itself. The
  object checks it before its write unit, since WebCrypto is async, then holds the device's
  key in the unit to the one it checked.
  - A helper-held device's report is refused unsigned, or signed by another key or for
    another check.
  - An app-held device's report is taken as `missing`.
- **The owner is told** (`device_not_protected`, a `state` notice by the device's name and the
  first six characters of its id, so two computers of one name keep a notice each) while an
  app-held device reports. It is let go when that device is replaced or revoked.
- **The app** asks the pairing with the helper's key, hands the helper the device code
  (`claim`; the old `pair` request is gone), and shows a keychain device from before as the
  pairing the next one replaces: "Move it to the protected copy". Until the owner approves,
  that computer takes no runs. Once the claim lands, the keychain's copy is forgotten.
- **Carried from #5897's round 7:** the root-env guard fails any environment taken from
  `process` or `node:process` in any form, and reads `install/` and `helper/` recursively.

**§12, review round 1** (review 6123086641):
- **The threat: a key of the user's own processes, approved as the protected copy.** The
  pairing is asked on the owner's app token, which a process of the user's can read. So it can
  ask a pairing with `helper_key` set to a key it made, the approval page would have called
  that "its protected copy", and once approved it can sign reports `proven` with its own key.
  The design's "the approval page says it is the protected copy" asserted what the doors can't
  know.
- **The fix: the owner matches the key's fingerprint.** `helperFingerprint`
  (`contract/src/device.ts`, one module for every side) is SHA-256 of the key's 32 bytes, its
  first 80 bits in base32 as four groups of four (`ABCD-EFGH-IJKL-MNOP`). It is shown:
  - on the approval row, for every helper pairing, replacing or new: "It asks as its protected
    copy of TinyAssets, with the key …. Pair it only if that computer shows the same key";
  - in the desktop window while it pairs and while a pairing waits to move, read from the
    helper's `status`;
  - by the installer, when it finishes;
  - in `/var/lib/tinyassets/helper.fingerprint`, which the helper writes at each start, root's
    and 0644. The state folder is now 0755 so anyone can read it; each user's device key stays
    in its own 0700 folder (`users/<uid>`), and `identity.pem` stays 0600.

  The window names the file, and the approval row names both. Which file is the owner's to
  say, by the pairing's system (`helperFingerprintFile`, a pairing's `fingerprint_file`), so
  the page keeps no copy of it (round 2, review 6123717304).
- **A helper's pairing only where the file is (round 3, review 6124110254).**
  A forger that names its pairing `os: macos` would have dropped the file from
  the row, leaving the window, which a tampered app can fake, as the one place to check. So the
  owner refuses `helper_key`, and with it `replaces`, from a system with no such file: "no
  protected copy of TinyAssets runs on macos yet". Every helper pairing's row names its file.
  Only Linux's entry is in `helperFingerprintFile`'s table today; a new system's entry, its
  root-owned file in place, is what opens helper pairings there.
- **The limit that remains.** The window is the app's, so a tampered copy of the app can show a
  false fingerprint there until §13's attested releases. The installer's output and the root
  file can't be forged by the user's processes: the window says to read the file too. A forged
  key is also one the owner must approve against a mismatch, on their own session.
- **A cancelled move ends its claim.** A claim now runs only while it is the user's latest: a
  `cancel` from the app, or a newer `claim`, supersedes it, and its poll loop checks before
  each poll. So a pairing the owner approves after it was abandoned is never claimed, as no
  other process holds the helper's proof. The root trials claim, cancel and then approve that
  pairing; claim again, claim a third time and approve the second; then approve the third.
  Neither earlier pairing is polled after it is left, each claim ends, and only the third is
  paired.

### 13. The installer's trust root

**The fault.** Root installs what it finds in the user's app copy (the bundles, the records
and locks, the app's own Node via `pkexec`), and then hashes it into the manifest. An unruled
run's shell can edit that copy before the owner clicks Install, and every later start is
`proven` (§10 said the helper never installs from a path the user's app hands it). With no
Node on the system, `--runtime` is never passed, so Install fails.

**Options weighed:**

| | A signed distribution package (`.deb`/`.rpm` from our own repo) | An attested release manifest the helper checks |
|---|---|---|
| What checks it | apt or dnf, against a key in a root-owned keyring | the installer and then the helper, against the release workflow's identity and Sigstore's trusted root, built into each |
| Coverage | one package format and repo per family (Debian, Fedora); others none | every Linux, and the same mechanism on macOS's dev path (§14) |
| Updates | the OS's own update | the helper's (§10's plan) |
| New secrets and hosting | a GPG key, and an apt and a dnf repo to host | none: no key (keyless attestation, "§13, keyless"); the artifacts on GitHub Releases (the repo is public) |

**Chosen: the attested release manifest**, because it is one mechanism for every Linux and the
macOS dev path, and needs no repo hosting.
- **A release** publishes `release.json`: for each file of the install, its path, size and
  SHA-256:
  - the Node runtime for each platform (from nodejs.org's own tarball, its digest pinned);
  - the helper and runner bundles;
  - each engine's record and lock.

  The release workflow attests it (`release.json.sigstore.json`, "§13, keyless"). The
  workflow's identity and Sigstore's trusted root are compiled into the installer.
- **The first install** is a fresh download, like any app: the user runs the installer they
  downloaded (a small `tinyassets-install` from the release page). What it must trust is that
  download, over TLS from GitHub, and the identity and trusted root in it. It never runs code from the user's app
  copy. The app's Install button opens that page and says why, instead of running `pkexec`
  on its own files.
- **Fetched and checked.** The installer fetches `release.json` and its attestation over
  TLS, verifies the attestation, then fetches each file into a root-owned staging folder and
  checks its digest. It installs only what verified, and keeps the attestation in the install
  (under the manifest like the rest). Each engine installs from its lock, bundled in the
  installer: every package's tarball checked by the lock's integrity hash. Since
  `engine-install-one.md` that is the core's install, with no npm and no install script, its
  CLI's check run as the registered user; the tree is then made root's.
- **Later installs and updates** are the helper's: it fetches and checks the same way, by
  the identity and trusted root built into the installed helper, which only root writes. An agent that tampered with the user's app copy changes nothing
  the helper reads: the app can only ask the helper to update, never hand it a file or a
  path. A tampered install itself (only root can write it) is repaired by a fresh download.
- **The runtime** is the release's Node. Slice 1 already fetches a pinned Node, so no system
  Node is needed (`install/runtime.ts`). §13 moves that pin from this app's files into the
  attested release, and `--runtime` goes.
- **No secret.** The first design had one Ed25519 signing key, a founder ask to make and
  store. "§13, keyless" replaced it before any release was published: nobody holds a release
  key, so none can be lost, leaked or rotated.
- **Size:** its own PR (`untangle/device-release-manifest`), after §12's.

**§13, research before building** (2026-12-01):
- **Where a release's files come from:** `releases/download/<tag>/<file>` answers 302 to
  `release-assets.githubusercontent.com`, and `releases/latest/download/<file>` answers 302 to
  the tagged URL (probed on a public repository's release). No trust rests on those hosts:
  every file is checked by its digest, and the manifest by its signature. A GitHub Release holds
  files by name alone, with no folders, so a release named each engine's lock
  `lock-<id>.package.json` and `lock-<id>.package-lock.json` (none since
  `engine-install-one.md`: the installer bundles the locks).
- **A lock's scripts, never as root** (retired by `engine-install-one.md`: no place runs a
  lock's script, and the build account is gone):
  `unshare --pid --fork --kill-child --mount-proc` then
  `setpriv --reuid --regid --clear-groups --no-new-privs` ran `npm install` with a postinstall
  as an unprivileged uid, and a `setsid sleep` the script left behind ended with the
  namespace; without the namespace it survived. Both tools are util-linux's (Debian bookworm's
  `util-linux` holds both). The account is a system account of its own, `tinyassets-build`
  (`useradd --system`: Debian's `passwd`, Fedora's `shadow-utils`, Arch's `shadow`), not a bare
  uid, which a systemd dynamic user could also be given and so write that service's files. npm
  runs as that account even with no passwd entry, but the account makes that moot. A proxy's
  certificates root may read and the account may not (one under root's home) are copied into
  the account's npm home for it.

**§13, as built (the release manifest and the fresh-download installer; the helper's
verified updates are the next PR), keyless since 2026-12-06 ("§13, keyless"):**
- **What a first download trusts, plainly:** `tinyassets-install` as downloaded over TLS from
  GitHub's release page, and what it carries: the SHA-256 of each system's Node tarball and of
  `installer.mjs`, which carries the release workflow's identity and Sigstore's trusted root.
  Nothing else is trusted: not this app's files, not the user's environment. The release
  page's notes list every file's SHA-256, the installer's first. That catches a download
  corrupted on its way, not a release someone changed: whoever could change a release's files
  could change its notes too. The release's attestation names `tinyassets-install` too, so
  `gh attestation verify tinyassets-install -R TinyAssets/TinyAssets` checks a download for
  anyone with `gh`; nothing on the device checks the script that starts it.
- **The release** (`install/release.ts`, `install/verify.ts`, `install/build-release.mjs`,
  `install/check-release.mjs`, `install/verify-release.mjs`): a manifest (`release.json`:
  `format`, a `version` one above the last release's, each file's size and SHA-256, and each
  system's Node tarball URL and SHA-256), the release workflow's attestation over every file
  (`release.json.sigstore.json`, a Sigstore bundle), the bundles, the engines' locks,
  `tinyassets-install` and `SHA256SUMS`. The builder builds the bundles, with the committed
  Sigstore trusted root (`install/sigstore-trusted-root.json`) built into each
  (`TA_TRUSTED_ROOT`), and writes the manifest, holding no secret and no token. The checker
  checks each file against the manifest and the manifest's version, writes `SHA256SUMS`, and
  loads no dependency. The verifier verifies the attestation as a device does.
- **The installer** (`install/tinyassets-install.sh`, filled in for each release by
  `build-release.mjs`; `install/main.ts`): every command it runs, the installer's Node among
  them, runs on a clean environment. It fetches only under root's own state, never `TMPDIR`,
  by curl alone (wget can bound neither a file's size nor every redirect's scheme), over HTTPS
  alone, redirects too, each fetch bounded by ten minutes and by the file's size it carries
  (curl's `--max-filesize`, and, on any curl, the file size limit `ulimit -f` within a block),
  and checks Node's tarball and the installer by their size, then their SHA-256. The
  installer verifies the manifest's attestation (`verify.ts` `verifiedRelease`), refuses a
  manifest that names another release than the tag it was fetched from (`desktop-v<N>`, which
  `tinyassets-install` carries) and a release older than the one installed, fetches and checks
  each file, and installs only those, the manifest and its attestation kept in the install.
  `installer.sh`, `--runtime` and the app's `pkexec` install from its own files are gone. The
  app's Install button opens the release page and says why.
- **What verifies a release** (`verify.ts`): the attestation, offline, against the trusted root
  built into the verifying bundle, by `@sigstore/verify` (bundled, so nothing is fetched and no
  `node_modules` is on the device), with at least one Rekor entry, one CT log timestamp and
  one verified time, and an exact policy, `RELEASE_SIGNER`:
  - the certificate's one SAN is
    `https://github.com/TinyAssets/TinyAssets/.github/workflows/platform-desktop-release.yml@refs/heads/main`,
    matched whole;
  - its Build Config URI (`…57264.1.18`, the run's top-level `workflow_ref`) is that same
    URL, so a certificate for this workflow called by another as a reusable one is refused on
    the device, not only by the guard that holds `on` to `workflow_dispatch`;
  - its issuer (`…57264.1.8`) is `https://token.actions.githubusercontent.com`;
  - its source repository ref (`.1.14`) is `refs/heads/main`, its source repository id
    (`.1.15`) this repository's, `1208233481` (no renamed or reused name carries it), its
    runner environment (`.1.11`) `github-hosted`, and its build trigger (`.1.20`)
    `workflow_dispatch`;
  - the bundle is a DSSE envelope over an in-toto v1 statement of SLSA provenance v1, naming
    `release.json` once, with these exact bytes' SHA-256.
  Only then is `release.json` parsed. Its version, rollback and file checks are as before:
  keyless changes only who vouches for it.
- **Which identity and trusted root check a release:** a fresh download's, the ones built into
  its installer; the helper's own updates (§13's next PR), the ones built into the installed
  helper, which only root writes. Each release builds in the trusted root current at its build,
  so each passes the next one on, as `next_key` did. No install file holds trust: `keys/` is
  gone.
- **The workflow** (`platform-desktop-release.yml`): dispatched by hand from `main` only, with
  no input. Publishing is outward-facing, so nothing else runs it, and no pull request
  publishes: the root trials build, check, attest with a stand-in Sigstore and verify, and
  serve the release from the machine itself. Four jobs, each on its own runner:
  - **`build`**, with no secret and no environment: it finds the version, one above the last
    `desktop-v` release, pins every action by SHA, keeps no token in its checkout, installs
    with `--ignore-scripts` (as `desktop-chat-release.yml`), builds the release's files by
    esbuild, and uploads them as the run's artifact. Its output is trusted for that release's
    content: the attestation covers what it built, as it built it.
  - **`attest`** (`needs: build`), in the main-only `production` environment (no longer where
    trust lives, but a second, server-side refusal of any ref but `main`), the only job with
    `id-token: write` and `attestations: write`. Every step of a job that can mint the token
    could attest as the release (the certificate names the workflow, not the job), so it
    installs nothing and runs only GitHub's own SHA-pinned actions and the checker. It checks
    the built files, writes `SHA256SUMS`, attests every file (`actions/attest`), and keeps the
    attestation beside them.
  - **`verify`** (`needs: attest`), no token beyond reading: it verifies the attestation as a
    device does, so a certificate a device would refuse fails the release before it is
    published.
  - **`publish`** (`needs: verify`), the only job that may write a release, installs nothing,
    holds the version one above the last `desktop-v` release again, and publishes.
  `ci/guards/release-signing.test.ts` holds all of it: `id-token: write` the attesting job's
  alone, no workflow naming the old key, the pins, installs and artifact paths, the order of
  the jobs, the checker's imports free of esbuild, the build and the verifier, the version
  rule, and the workflow the only attester and publisher. `release.test.ts` holds the policy's
  workflow the one that attests.
- **The version is not an input.** The keyed design took `version` and `next_key` from whoever
  dispatched it. Dispatching needs write access, not a merge, and a dispatch *on* `main`
  passes `production`'s rule, so `next_key` was a key-takeover input (name your own key, and
  every install that took the release trusted only yours), and a `version` of
  9007199254740991 would have frozen every later release. Both are gone: `next_key` with the
  key, and the version found by the workflow. No release had been published (the public half
  of the key was never committed), so no device was exposed.
- **Every fetch is bounded:** the manifest by 1 MiB and its attestation by 64 KiB (a real one
  is about 11 KB) before either is parsed, each file by the size the attested manifest gives
  it, cut off as soon as the body passes it, and each by a deadline (`RELEASE_FETCH_MS`), all
  failing loudly.
- **The network's certificates** are the installer's Node's own reading of
  `NODE_EXTRA_CA_CERTS`, which the entry passes; the copy for the build account
  (`certificatesOf`) went with the account (`engine-install-one.md`). The installer's fetches
  go by the network's proxy (`--use-env-proxy`).
- **Trials, with a stand-in Sigstore** (`test/sigstore.ts`: `@sigstore/mock`'s Fulcio, CT log
  and Rekor, under keys of the trial's own, its trusted root built into the trial's installer;
  `test/made-release.ts` runs the workflow's own scripts): a release one of whose files changed
  after its attestation installs nothing; an installer sent past its size installs nothing;
  release 1 attested by another workflow, on another branch, in another repository (by id),
  by another issuer, on a self-hosted runner, for a `push`, with another workflow calling
  this one, or building another ref than its SAN's, installs nothing, each certificate field
  held on its own, and the workflow's verifying step refuses it; nor with
  its `release.json` changed after its attestation, or its attestation past 64 KiB; release 1
  as attested passes the verifying step and installs under a `sudo -E` environment
  (`NODE_OPTIONS`, `TAR_OPTIONS`, `XZ_DEFAULTS`, the user's `TMPDIR`) with none of it running;
  release 2 installs over it, and release 1's installer, older, is then refused. Since
  `engine-install-one.md`, release 1 runs under a caller's umask of 077 and through a proxy,
  and each engine is checked installed, fetched by the proxy, root's and run by the user; the
  build account's trial went with it. The unit tests
  (`runner/release.test.ts`) hold each field of the policy, an attestation over other bytes or
  under another trusted root, and the fetch bounds. The macOS trial makes its release the same
  way.

**§13, keyless (research and design, 2026-12-06).** The release key, its `production` secret,
the founder's ask to make and store it, its backup and its lost-key recovery are gone: a release
is attested by its workflow with a GitHub artifact attestation (Sigstore keyless, the
public-good instance, which a public repository gets on every current plan with no setting).
- **Evidence, each read 2026-12-06:**
  - GitHub's artifact attestation docs and `actions/attest` v4.2.2 (`1e69f48a`, 2026-08-04),
    its `action.yml` and README: `subject-path` (a glob, up to 1024 subjects), the output
    `bundle-path` (the Sigstore bundle, JSON), `id-token: write` and `attestations: write`
    (`artifact-metadata: write` only for a registry's storage record), SLSA provenance by
    default, the public-good instance for a public repository [K1, K2, K3].
  - Fulcio's `docs/oid-info.md` and identity config: the SAN is the job's `job_workflow_ref` at
    `https://github.com`, and the OIDs above, with `.1.23`, Deployment Environment, the newest
    [K4]. A real public-good certificate (npm's provenance for `@sigstore/verify@4.1.3`, built
    by sigstore-js's release workflow) shows each v2 extension's value as a DER UTF8String and
    no `.1.23`, its job naming no environment. Its `.1.18` is
    `https://github.com/sigstore/sigstore-js/.github/workflows/release.yml@refs/heads/main`, the
    same as its SAN, as Fulcio's `build-config-uri: "{{ .url }}/{{ .workflow_ref }}"` gives it
    for a workflow no other calls.
  - `@sigstore/verify` 4.1.3's source [K5]: `new Verifier(toTrustMaterial(root), thresholds)`
    and `verify(toSignedEntity(bundle), policy)` fetch nothing; a policy's SAN is matched as a
    regular expression (so ours is anchored and escaped), and each OID's value as the
    extension's raw bytes. That real bundle verified offline against the committed root with
    its own identity, and was refused with another repository id or trigger.
  - The trusted root: `install/sigstore-trusted-root.json` is verbatim from
    `https://tuf-repo-cdn.sigstore.dev/targets/6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66.trusted_root.json`,
    as Sigstore's TUF targets metadata v14 names it (snapshot v166, timestamp v853), fetched
    2026-12-06; the same bytes as `@sigstore/tuf` 5.0.2's seed. A refresh is an ordinary PR
    from the same place, recorded here the same way.
  - Pinned: `@sigstore/verify` 4.1.3, `@sigstore/bundle` 5.0.1, `@sigstore/protobuf-specs`
    0.5.2 (with `@sigstore/core` 4.0.1), and, for tests, `@sigstore/mock` 0.13.1: each
    published before 2026-11-22 (installed with `npm install --before`), none with an install
    script.
- **What is trusted beyond GitHub:** Sigstore's Fulcio, to issue a certificate only to the
  identity a GitHub token proves; Rekor and the CT log, whose public records make a wrongly
  issued certificate, or a release attested while `main` was in an attacker's hands, seen by
  anyone. Such an attacker attests only while in control, publicly, and leaves nothing to steal
  or revoke; the keyed design's key, once taken, signed offline, silently, for good.
- **Offline, and a stale trusted root:** verifying fetches nothing: no Rekor, no TUF, no GitHub
  API. A trusted root has no built-in expiry, and an old one verifies new attestations until
  Sigstore rotates the keys they need [K3]. A device that missed every release across a
  rotation fails closed, refusing the new release and keeping what it has, and is recovered by
  a fresh download. If rotations prove frequent, the helper's updater may add a TUF refresh,
  its built-in root the floor (§13(b)).
- **The cost:** the verifier parses X.509, ASN.1, DSSE and protobuf JSON as root over bytes a
  release page serves, before verification succeeds, where a key's check parsed 64 bytes. It
  is bounded by the 64 KiB cap and by parsing nothing else first.
- **What it does not remove:** Apple's Developer ID and notarization, and a Windows
  Authenticode identity (Founder asks 1 and 2): platform trust Sigstore cannot stand in for.
- **The helper does not verify releases yet:** its updater is §13's next PR
  (`untangle/device-release-updates`). The trusted root is already built into every bundle,
  the helper's included, and the updater verifies by `verify.ts` as the installer does.
- [ ] `live:` the first release (research point 11). From its attestation's certificate,
  confirm the SAN (a workflow that is not reusable: `job_workflow_ref` names the workflow
  itself) and `.1.14`, `.1.15`, `.1.18`, `.1.11` and `.1.20` match `RELEASE_SIGNER`, and whether
  `.1.23` is set: only if it is, pin it to `production` in `RELEASE_SIGNER`, which until then
  must not require it. Record the bundle's log form (Rekor v1 with its signed entry timestamp,
  or v2 with a timestamp authority's) and that the `verify` job accepted it. A skip is not a
  pass; if anything differs, `verify` fails the release and nothing is published.

### 14. Slice 2 (macOS): a dev path the founder can install now, then the signed path

The founder's device is a Mac, which after slice 1 reports `missing`. The Developer ID
certificates aren't in hand. The question was whether a path without them can hold.

**Findings:**
- **No `.pkg` is needed for the dev path.** The first install is §13's fresh-download
  installer, run with the admin password:
  - from Terminal, `sudo` runs it;
  - from the window, AppleScript's `do shell script ... with administrator privileges` runs
    it, the macOS counterpart of `pkexec`. It still works on macOS 26, but Apple advises
    against it in a widely distributed product [A8], so it is the dev path's alone.
- **Gatekeeper:**
  - It checks a quarantined download at its first open. Since macOS 15, Control-click Open no
    longer overrides it: the user goes to Privacy & Security, clicks Open Anyway, and
    authenticates [G1, G2].
  - A file built locally, or fetched by a tool that sets no quarantine, never meets that
    check [G3].
  - Gatekeeper checks a package once, at install, and "does no further checks on the content
    it installed" [G4].
  - So the dev path's only Gatekeeper step is the one download, if a browser fetched it. Its
    own fetches (Node's `fetch`) set no quarantine. Unprobed: to check on the founder's Mac.
- **The daemon:** a legacy plist in `/Library/LaunchDaemons`, root-owned 0644, loaded with
  `launchctl bootstrap system`. `SMAppService` needs a Team ID, so it is the signed path's
  (§11).
  - Background Task Management notifies the user ("Background Items Added") and lists the
    daemon in Login Items, where they can turn it off. A daemon that is off means no helper,
    so `missing`, which is the safe direction.
  - Whether a legacy plist needs an approval, and how macOS 26's background-task prompt
    treats it, is undocumented [A5]: probed at the founder's install.
- **Not the official Node as is (a finding):** Node's macOS release is signed with
  `get-task-allow`, `allow-dyld-environment-variables` and `disable-library-validation`
  [N1].
  - A debugger may attach to a process with `get-task-allow`: a non-root user after one
    admin authorization, then for 10 hours. Without it, a hardened-runtime process is
    protected by SIP even from debuggers [A6].
  - So the installer re-signs the release's Node ad hoc (`codesign --force -s -
    --options runtime`), keeping only `allow-jit`, `allow-unsigned-executable-memory` and
    `disable-executable-page-protection`, and records the result's digest.
  - Ad-hoc signatures run on Apple Silicon [G3]. Whether Node runs under library validation
    with these three is unprobed: the first CI run checks it.
- **The start proof on APFS:**
  - **Owner and mode:** unchanged. `/Library/Application Support` is `root:admin` 0755, and
    the proof checks owner and group or other write, not the group.
  - **Firmlinks:** `/Library` reaches the data volume transparently, and `realpath` keeps the
    path.
  - **Xattrs** (`com.apple.provenance`, `com.apple.quarantine`) change neither owner, mode nor
    bytes, so the proof ignores them [G5]. The installer removes quarantine, so launchd's
    Gatekeeper check never stops the daemon.
  - **ACLs (a finding):** a macOS ACL can grant write while the mode bits show none. Only an
    owner can set one on its own file, but an inheritable ACL on a parent passes to new
    files. So the installer strips ACLs (`chmod -R -N`), and the proof refuses any `allow`
    entry granting a write right on the tree and its ancestors (read with `ls -led` and
    `ls -leR`).
  - **Linux's ptrace check becomes two:** SIP enabled (`csrutil status`), and the runtime's
    signature holding the hardened runtime without `get-task-allow`. Otherwise the state is
    `unprotected`.
- **The client check by user holds on macOS:** XNU checks write permission on the socket
  file at `connect` (`unp_connect`'s `vnode_authorize(... KAUTH_VNODE_WRITE_DATA ...)` [X1]),
  and Apple's DTS names file permissions as a supported Unix-socket protection [A7].
  `LOCAL_PEERTOKEN` with a code-signing check is the signed path's (Team ID) upgrade.
- **fd 3 on macOS:** `helped.ts`'s close-on-exec check reads Linux's `/proc` and refuses
  elsewhere. Slice 2 needs a macOS read of the flag (`lsof -p` in the helper before it starts
  the runner, or the probe re-exec'ing a shell, as the Linux trial does).

**The plan:**
1. **The dev path first, for the founder's first hooked device run.** It uses:
   - §13's installer and attested release;
   - §12's helper identity;
   - the re-signed Node;
   - the legacy daemon;
   - the APFS proof, with ACLs, SIP and the signature checks.

   CI's root tier runs the same trials on a macOS runner: install, each tamper, a debugger's
   attach to the runner refused, and the control (the official Node, attachable). Hosted
   macOS runners already build the app (`desktop-chat-app.yml`), so this is no new spending.
   The founder's install is the live check of what CI can't see: Background Task
   Management's notice, any approval, and macOS 26's prompt (`live:`).
2. **The signed path once the certificates exist:** a notarized `.pkg`, `SMAppService`, and
   the client checked by Team ID (`LOCAL_PEERTOKEN`).
3. **Never a silent fallback.** The release manifest (§13) names its signing kind for each
   macOS file, `developer-id` or `ad-hoc`, and the install's manifest records it.
   - A release build for macOS sets `developer-id`, and fails, rather than signing ad hoc,
     when the identity is absent.
   - Only a dev build's installer accepts `ad-hoc`.
   - The window says which the install is.

**Order:** §12 (the doors and owner, then the helper), §13, then slice 2's dev path, each its
own PR from main (the dev path: "Slice 2, as built"). Without §12 and §13, a macOS install
would carry both faults to a second system.

**Owed, each its own PR from main once the design is approved:**

- [x] The helper's own identity, claimed with proof of its key and replacing the old key, and
  `proven` trusted only from its signed report (§12): `untangle/device-helper-identity`.
  Done (#5899).
- [ ] The signed release manifest, the fresh-download installer and the helper's verified
  updates, in place of installing from the user's app copy (§13):
  `untangle/device-release-manifest`.

The line above is two PRs: `untangle/device-release-manifest` itself builds the manifest, the
fresh-download installer and the release workflow ("§13, as built"); the helper's verified
updates are its second, `untangle/device-release-updates`, which ticks it.

## Slice 2, as built (macOS's dev path, 2026-12-01)

`untangle/device-install-macos`: the protected install on a Mac before any Apple certificate,
so the founder can install it and pair for the first real device run. §14's plan, its dev path
only.

**Research before building (Fact 14), every source read 2026-12-01:**
- **A legacy daemon:** its file goes in `/Library/LaunchDaemons`, "owned by the root user", and
  "must not be group writable or world writable"; `Label` and `ProgramArguments` are required
  [A9]. `launchctl bootstrap system <file>` loads it into the system domain, `bootout
  system/<label>` removes it, and "root privileges are required to make modifications" [A11].
  `KeepAlive`'s `SuccessfulExit` false restarts it when it fails and implies `RunAtLoad`
  [A10]. A daemon names no `UserName`, so it runs as root.
- **A `.pkg` or the shell installer:** `pkgbuild` signs only "optionally" and stamps root:wheel
  [A12], so an unsigned package is buildable. But Gatekeeper evaluates "installer packages
  downloaded from outside the App Store" at their first open [G6], which on macOS 15 is Privacy
  & Security's Open Anyway [G2].
- **Re-signing Node:** `codesign --sign -` signs ad hoc, `--options runtime` turns on the
  hardened runtime, and `--options` before `--sign` "is ignored silently" [A13].
- **Owner checks on APFS:** unchanged from §14: root's, no group or other write; the group may
  be `admin` (`/Library/Application Support`) or `wheel`, and is not read.

**Chosen: §13's attested-manifest shell installer, not a `.pkg`.** One reason is enough, and
there are four:
- The trust root is the attested release manifest on both systems. An unsigned `.pkg` would carry
  or fetch the same release and add no trust, since nothing checks an unsigned package.
- Gatekeeper evaluates a downloaded package at its open, so an unsigned one costs the owner
  Open Anyway. `sudo sh tinyassets-install` hands the script to the shell as input, which is
  not opening downloaded software. That it shows no prompt is unprobed: the founder's install
  says.
- `pkgbuild` runs only on macOS, and the release's build job is Linux's.
- One installer for both systems, and one set of root trials' shape.

**What differs is data** (`desktop/install/system.ts`, one entry a system; Direction 2). The
installer, the helper and the proof run the same code, and read there:

| | Linux | macOS |
|---|---|---|
| install root | `/opt/tinyassets` | `/Library/Application Support/TinyAssets` |
| helper's state (the contract's `HELPER_STATES`) | `/var/lib/tinyassets` | `/var/db/tinyassets` |
| sockets | `/run/tinyassets` | `/var/run/tinyassets` |
| service | systemd unit | `/Library/LaunchDaemons/io.tinyassets.helper.plist`, root 0644, `launchctl bootout` then `bootstrap system` |
| a user's account | `getent passwd` | `id -P` (a Mac's users are not in `/etc/passwd`) |
| an engine's CLI checked | as the user, Node's `uid`/`gid` (`engine-install-one.md`) | the same |
| the runtime | as released | re-signed ad hoc, hardened runtime, only V8's three entitlements |
| ACLs | shown in the group bits (their mask) | cleared by the installer (`chmod -R -N`); any `allow` of a write on the tree or above it is `tampered` (`ls -le`) |
| who could reach into the runner (`unprotected`) | Yama's ptrace scope below 1 | SIP not wholly on, or the runtime not hardened or granting more than V8's three |

The shell installer picks its state, its SHA-256 tool (`sha256sum`, `shasum -a 256`) and its
Node by `uname`, the marks filled from the same table and the contract by `build-release.mjs`.
Its checks are POSIX's (`ls -ln`, `find -perm`, `wc -c`), which both systems' tools speak.

**Found while building, fixed here (Fact 17):**
- **Root's PATH held `/usr/local`,** which Homebrew on an Intel Mac gives the user to write. A
  root `PATH` lookup there runs the user's program. Root's PATH is now `/usr/sbin:/usr/bin:
  /sbin:/bin` on both systems, the shell's and `rootEnv`'s.
- **The helper read `/etc/passwd`,** where no Mac user is, so on macOS it would serve no one.
- **`LANG=C.UTF-8` is not a macOS locale:** root's processes and the shell run on each
  system's own (`locale`: Linux's `C.UTF-8` as before, macOS's `C`).
- **macOS's CoreFoundation puts `__CF_USER_TEXT_ENCODING` in every process,** `env -i`'s
  too, so the installer's clean-environment check took it for the caller's (the macOS
  trial's first run). It is macOS's entry's own variable (`own`), so a Linux entry still
  refuses it (review 6142179049).
- (This bullet and the PID namespace one below are the build account's, gone since
  `engine-install-one.md`.) **A build account a first making cut short** (an id, but no
  group, shell or password) was
  never finished on macOS, since `dscl` ran only while `id -u` failed. Every `dscl -create`
  sets what it names, so all of them run each time, on the id the account or its group
  already has (review 6142179049). Linux's `useradd` writes the account whole or not at all.
- **The device's name for its system** was kept twice, in the table and in the app's pairing;
  it is the table's alone now (`DEVICE_OS`, Windows included).
- **No PID namespace on macOS, and launchd keeps a uid's agents:** after a lock's scripts,
  root kills every process of the build account's (`pkill -9 -U`), ends the account's
  `user/<uid>` launchd domain (`launchctl bootout`, `endSession`), and waits until `pgrep -U`
  finds none, as a killed process is listed until it is reaped (ten seconds, a liveness
  bound). It runs on both systems; on Linux the namespace has already left none, and there is
  no domain to end.
  - **Why the domain is ended, not the check narrowed:** the macOS trial found `distnoted`
    outliving the kill: launchd starts it, and its like (`cfprefsd`), for any uid that runs
    processes, and starts it again when killed. Narrowing the check to the build's own
    descendants can't be honest on macOS: an orphan a script leaves is reparented to launchd,
    so its descent from the build is lost, and with no PID namespace nothing else marks it. So
    every process of the account's must go, the agents launchd keeps for it too; the account
    is the build's alone, so that ends nothing else. `bootout` fails where the account has no
    domain; `pgrep` says what is left.
  - A first try, `kill -0 -1` as the account itself right after `kill -9 -1`, still found a
    process; root's `pgrep` then named it: `distnoted`.
- **The runner's fd 3 check read Linux's `/proc` and refused elsewhere.** It now asks a shell
  it starts whether `/dev/fd/3` is there, which is the property itself, on both systems. The
  Linux root trials pass with it.
- **The tree's ACL listing grew with the install:** `ls -leaR` over the engines overflowed
  `spawnSync`'s buffer on the macOS runner, which the proof rightly took as `tampered`. Only
  the listing's ACL entries come back now (`awk`, with bash's `pipefail`, so a failed `ls`
  still fails), so the read is as small as the ACLs, whatever the install's size. Owner, group
  and mode were already read by the proof's own walk (`lstat`).
- **The proof's and the installer's `owner` options** had no caller: gone.
- **The window's `unprotected` words named only Linux's ptrace scope;** they name SIP for a
  Mac.

**What `install` says, honestly:** `proven` on a Mac only when every path is root's with no
write by mode or ACL, the manifest's digests hold, SIP is wholly on, and the runtime is hardened
without `get-task-allow`. Anything else names no tier, so ruled and hooked runs go to the
sandbox. The owner now takes a macOS helper's pairing: `helperFingerprintFile("macos")` is
`/var/db/tinyassets/helper.fingerprint`, root's and 0644. Windows' stays refused.

**Shown in CI:** `platform-desktop-macos.yml` runs the macOS root trial (`test/root-macos.ts`)
on a throwaway `macos-15` runner, for a pull request that changes the protected install. macOS
has no mount namespace, so the trial writes the machine's own paths, and `root.mjs` refuses it
anywhere but CI. A release attested by a stand-in Sigstore installs by its own
`tinyassets-install`, launch daemon included. Then it checks:
- the proof (`unprotected` for SIP alone where the runner runs with SIP off), every path
  `root:wheel`;
- the hardened runtime, which runs, and each engine the core installed from its lock, run on
  it as the user (every engine since `engine-install-one.md`);
- the helper under launchd: its key in its root file and at the user's socket, the same key
  the installer printed;
- fd 3 closed at exec;
- an ACL's write and a group's write each `tampered`.

Its first passing run (job 143081816955, on `macos-15`) answered §14's unprobed points:
- the ad-hoc re-signed Node, with the hardened runtime and library validation on, runs, and
  Claude Code from its lock runs on it (`2.1.309 (Claude Code)`);
- the runner's fd 3 check passes on macOS too. There it shows libuv's spawn default, not fd
  3's own flag: on Apple, libuv spawns with `POSIX_SPAWN_CLOEXEC_DEFAULT`, so no child of a
  Node process inherits a descriptor it isn't handed (review 6142179049). The property the
  runner needs holds by that default, for its children and an engine's alike;
- CI's macOS machine runs with SIP off (`csrutil status`: disabled), so the install there is
  `unprotected`, as it should be. `proven` on a Mac with SIP on is the founder's install to
  show.

**The founder's first install (the `live:` check), exactly:**
1. Once a release is published (the release workflow, on the founder's go),
   download `tinyassets-install` from the release page.
2. In Terminal: `cd ~/Downloads && sudo sh tinyassets-install`, with the Mac's admin password.
   It ends by printing the helper's key.
3. If macOS shows "Background Items Added", leave TinyAssets' item on in System Settings >
   General > Login Items & Extensions. Turned off, the helper doesn't run, and the computer
   takes no ruled run.
4. The one Gatekeeper step, only if a prompt appears (not expected, since `sh` opens no
   download): System Settings > Privacy & Security > Open Anyway, then the admin password.
   Leave Gatekeeper on.
5. `cat /var/db/tinyassets/helper.fingerprint` shows the key the installer printed. Open the
   TinyAssets app and pair: approve only if the approval page's key is the same.
6. Send back what `sudo launchctl print system/io.tinyassets.helper | head -20` says, the
   window's install line, and every prompt macOS showed.

**Owed:**
- [ ] `live:` the founder's first install on their Mac, by the steps above. It checks what CI
  can't see:
  - Background Task Management's notice, and any approval a legacy daemon needs;
  - macOS 26's background-task prompt, and Gatekeeper on `sh`;
  - SIP on, so `proven`;
  - as the user, `lldb -p <runner pid>` refused;
  - the runner's start, and the first hooked run;
  - the helper's own network (Node's, not the Mac's system proxy settings: `runner/helped.ts`)
    reaching the doors.
- [x] ~~The signed path, `untangle/device-install-macos-signed`, once Founder ask 1's
  certificates are stored. It brings:~~ Built, each as below (`device-install-macos-signed.md`).
  - ~~a notarized `.pkg`;~~
  - ~~`SMAppService`, its plist in the signed bundle;~~
  - ~~the client checked by Team ID (`LOCAL_PEERTOKEN`);~~
  - ~~the app and runtime signed with Developer ID;~~
  - ~~the manifest's signing kind for each macOS file, `developer-id` or `ad-hoc`, with only a
    dev build accepting `ad-hoc` (§14's plan 3).~~

  It was built in `untangle/device-install-macos-signed`, ahead of the certificates, so the
  release is one dispatch once they are stored: the release's `TinyAssets-Install.pkg`, signed
  by the Developer ID Installer identity, notarized and stapled (`sign-install`); the service
  bundle `TinyAssets Service.app`, its `SMAppService` daemon's plist
  inside, registered by the user and approved in Login Items; the helper serving only the app
  its Team ID signs, by the bundle's tool reading `LOCAL_PEERTOKEN`; the runtime the app's own
  Developer ID Node; and each Mac file's `signing` in `release.json`, with its Team ID, a
  release's installer accepting `developer-id` alone. A missing secret or identity fails the
  release, naming it.
- [ ] `live:` the signed path's first release run and the founder's first signed install from
  its `TinyAssets-Install.pkg`, owed in `device-install-macos-signed.md`.
- [x] ~~Found here, from before: the app reads the helper's `status` every 2 seconds for the
  link's state (`app/store.ts` `HelperLink`), and each `status` runs the whole proof: the
  runtime's ~100 MB hashed, the tree walked, and on macOS five commands. The link's state and
  the install's want their own pace, a design of its own (Fact 14):
  `untangle/device-helper-status`.~~ Done in `untangle/device-helper-status`
  (`device-helper-status.md`): the helper keeps its last proof, taken afresh at each runner's
  start (the gate, unchanged) or at the first `status` before any start, and `status` answers
  that one, so the 2 s poll reads only the helper's memory. Its `live:` check (the helper's
  CPU at rest on the founder's Mac) is owed there.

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

Linux and macOS's dev path need no ask: a release is attested keyless ("§13, keyless"), so
there is no release-signing key to make or store.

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
- [A6] Apple, Debugging tool entitlement (`com.apple.security.cs.debugger`):
  https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.cs.debugger
  (read 2026-11-30)
- [A7] Apple Developer Forums, "macOS 13+: Is LOCAL_PEERTOKEN a supported way to authenticate
  AF_UNIX peers?", DTS's answer: https://developer.apple.com/forums/thread/850777 (read
  2026-11-30)
- [A8] Apple Developer Forums, "One-time privilege escalation in non-sandboxed apps":
  https://developer.apple.com/forums/thread/768765 (read 2026-11-30, via search)
- [C1] Cloudflare Workers, Web Crypto (Ed25519 sign, verify and import):
  https://developers.cloudflare.com/workers/runtime-apis/web-crypto/ (read 2026-11-30)
- [G1] Apple Platform Security, "Gatekeeper and runtime protection":
  https://support.apple.com/guide/platform-support/gatekeeper-and-runtime-protection-supbb8762b42/web
  (read 2026-11-30)
- [G2] iDownloadBlog, macOS Sequoia's Gatekeeper change:
  https://www.idownloadblog.com/2024/08/07/apple-macos-sequoia-gatekeeper-change-install-unsigned-apps-mac/
  (read 2026-11-30, via search)
- [G3] Eclectic Light, "Living with(out) notarization":
  https://eclecticlight.co/2024/10/01/living-without-notarization/ (read 2026-11-30)
- [G4] Apple Developer Forums, "Resolving Gatekeeper Problems":
  https://developer.apple.com/forums/thread/706379 (read 2026-11-30)
- [G5] Eclectic Light, "Ventura has changed app quarantine with a new xattr":
  https://eclecticlight.co/2023/03/13/ventura-has-changed-app-quarantine-with-a-new-xattr/
  (read 2026-11-30, via search)
- [N1] Node.js, `tools/osx-entitlements.plist`:
  https://raw.githubusercontent.com/nodejs/node/main/tools/osx-entitlements.plist (read
  2026-11-30)
- [X1] XNU, `bsd/kern/uipc_usrreq.c` `unp_connect`:
  https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c (read
  2026-11-30)
- [A9] Apple, "Creating Launch Daemons and Agents":
  https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html
  (read 2026-12-01)
- [A10] launchd.plist(5): https://keith.github.io/xcode-man-pages/launchd.plist.5.html (read
  2026-12-01)
- [A11] launchctl(1): https://keith.github.io/xcode-man-pages/launchctl.1.html (read 2026-12-01)
- [A12] pkgbuild(1): https://keith.github.io/xcode-man-pages/pkgbuild.1.html (read 2026-12-01)
- [A13] codesign(1): https://keith.github.io/xcode-man-pages/codesign.1.html (read 2026-12-01)
- [G6] Apple Platform Security, "Gatekeeper and runtime protection in macOS":
  https://support.apple.com/guide/security/gatekeeper-and-runtime-protection-sec5599b66df/web
  (read 2026-12-01)
- [W1] Microsoft, `ALLUSERS`: https://learn.microsoft.com/en-us/windows/win32/msi/allusers
  (read 2026-11-30)
- [W2] Microsoft, single package authoring:
  https://learn.microsoft.com/en-us/windows/win32/msi/single-package-authoring (read
  2026-11-30)
- `desktop-app.md` [E3] (Windows signing options), `device-shell.md` §10 (signing),
  `device-managed-settings.md` §4 (the earlier admin-install sketch, which this replaces).
- [K1] GitHub Docs, "Artifact attestations":
  https://docs.github.com/en/actions/concepts/security/artifact-attestations (read 2026-12-06)
- [K2] `actions/attest` v4.2.2, `action.yml` and README:
  https://github.com/actions/attest/tree/1e69f48acb82d1966a394da916b4c1698aa569d6 (read
  2026-12-06)
- [K3] GitHub Docs, "Verifying attestations offline":
  https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/verify-attestations-offline
  (read 2026-12-06)
- [K4] Fulcio, `docs/oid-info.md` and `config/identity/config.yaml`:
  https://github.com/sigstore/fulcio/blob/main/docs/oid-info.md (read 2026-12-06)
- [K5] sigstore-js, `@sigstore/verify` 4.1.3's source:
  https://github.com/sigstore/sigstore-js/tree/%40sigstore/verify%404.1.3/packages/verify/src
  (read 2026-12-06)
