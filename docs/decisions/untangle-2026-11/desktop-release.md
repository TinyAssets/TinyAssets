# untangle/desktop-release as built (2026-12-09)

`untangle/desktop-release`, owed by `desktop-app.md` (its release line): the installable Mac
build of `platform/desktop/`. The research came first (Fact 14), read from `main` at
`9e1f3d8c5`; this is its first slice, macOS signed ad hoc, as designed there, with what the
build settled recorded below. Linux, the app's own version feed, the Developer ID-signed path
and Windows are each owed below with their branch; `runAsNode` is off since
`untangle/device-node` (`device-node.md`).

## The design, from the research

- **Packaging:** `@electron/packager` 20.3.0 and `@electron/fuses` 2.1.3 directly, the two
  pieces of Electron Forge the app needs, without Forge's makers (its dmg maker needs a native
  module's install script, and every install here runs `--ignore-scripts`), publishers (only
  the release workflow's `publish` job writes a release) or config loader. electron-builder 26
  was weighed and not chosen: a large tree pinning older `@electron/*` packages, its own
  signing and updater semantics, and a config surface in flux. Both new pins are the newest at
  least two weeks old, and neither, nor any of the 33 packages they bring, runs an install
  script.
- **One release, two zips:** the app is two more files of the attested `desktop-v<N>` release
  the protected install already uses, `TinyAssets-darwin-arm64.zip` and
  `TinyAssets-darwin-x64.zip` (`install/release.ts` `APP_SYSTEMS`, `appFile`), so there is one
  version, one attestation, one workflow and one feed. They are not in `release.json`'s
  files, so a protected install fetches none of them; `check-release.mjs` requires both, lists
  them last in `SHA256SUMS`, and `actions/attest` takes them as subjects, so
  `gh attestation verify` checks a download.
- **Fuses** (Electron's checklist item 19): one table, `build/mac.mjs` `FUSES`, with each
  reason beside it. `package.mjs` flips them with `strictlyRequireAllFuses`, so an Electron
  with a fuse the table leaves out fails the build, and the package check reads each back.
  `RunAsNode` is off since `untangle/device-node`, which the package check also proves by
  starting the binary as Node (its step 7, below).
  `--remote-debugging-port` is a Chromium switch, not a fuse, and no fuse covers it or
  `--remote-debugging-pipe` (corrected: a packaged app took them, so a process of the user's
  could start it with one and drive its page, and through the preload's calls reach the
  protected install's helper, which takes the app by its signature alone; since
  `untangle/device-install-macos-signed` a packaged app, started as the app, takes no
  command-line argument at all, since many other switches hand it to a caller's program too,
  `--renderer-cmd-prefix` among them; it says why and exits 1 before any window,
  `app/arguments.ts`; a run from this tree takes them, as its tests drive it so. A start of
  its binary as another kind of process, `--type=utility`, never reaches that check, so the
  binary is signed with a launch constraint, launchd alone as its parent (`mac.mjs`
  `LAUNCH_PARENT`), which macOS 14 and later enforce at its start with SIP on; the protected
  install's service runs only there. The package check sees the refusal of arguments, reads
  the constraint from the signature, opens the app by `open`, and no longer reads the
  packaged page over CDP, below).
- **Signing:** `build/sign-app.mjs`, one step whose identity and entitlements come from one
  table keyed by kind (`mac.mjs` `SIGNING`): `ad-hoc` now (identity `-`, the hardened runtime
  and V8's JIT), and `developer-id`, which had no identity yet and so refused to sign rather
  than fall back to ad hoc (corrected: since `untangle/desktop-release-signed` the release signs
  `developer-id` and pull requests ad hoc, `desktop-release-signed.md`). The research
  expected the ad-hoc kind to need
  `disable-library-validation` too, since ad-hoc code has no Team ID (electron-builder adds
  it); the package check launched the app without it on both Macs, so it is not taken, as the
  protected install's runtime does not take it either (`install/system.ts`). It signs
  inside-out (deepest first, a bundle's main executable before its other code,
  as `@electron/osx-sign` orders it), runs `codesign --verify --deep --strict`, checks
  `codesign --display` says the kind (`Signature=adhoc`), and zips with
  `ditto -c -k --keepParent`, which keeps the frameworks' links and so their seals. It loads
  only `node:` modules and the repository's own code.
- **Packaging and signing are two jobs** in the release workflow, so that once a certificate is
  in the signing job's keychain no dependency's code runs beside it: `package-app` (each Mac,
  no secret, the pinned tools) and `sign-app` (each Mac, installs nothing). Ad hoc,
  `sign-app` holds nothing; the signed path gives it the `production` environment and
  notarization (corrected: the `app-store` environment, where Apple's notarizing key already
  is, `desktop-release-signed.md`). A `version` job finds the release's number once, for
  every job after it.
  `build` puts the signed zips beside the protected install's files, and `attest`, `verify` and
  `publish` are as they were, the notes giving the Terminal install lines and the kind.
- **The install, before certificates:** one `curl` line in Terminal. A file `curl` fetches
  carries no quarantine flag, so an app signed ad hoc opens with no Gatekeeper step, and its
  valid signature means no "damaged" message on Apple silicon. A browser download falls back
  to System Settings > Privacy & Security > Open Anyway, which no source confirms for an
  ad-hoc app on macOS 26. update.electronjs.org and Squirrel.Mac are not used: both need a
  Developer ID signature, and `device-root-install.md` §3 already rejects ShipIt's
  user-writable staging.
- **The app's version is the release's:** the staged `package.json` says `<N>.0.0`, so
  `app.getVersion()` and the bundle's `CFBundleShortVersionString` say `N`.

## As built

- `platform/desktop/build/`: `app.mjs` stages the app as esbuild output (`app/main.mjs`,
  `app/preload.cjs`, `app/page/`, the runner's bundle, the staged `package.json`), with no
  `node_modules`; `package.mjs` packages it for `darwin` on `arm64` or `x64` (the bundle id
  `io.tinyassets.desktop`, the icon `assets/brand/tinyassets-app.icns`, Electron's zip checked
  against the pinned `electron` package's own `checksums.json`, `asar` with its integrity, the
  fuses flipped in `afterCopy`), unsigned; `sign-app.mjs` signs and zips it; `mac.mjs` holds
  the tables.
- `app/main.ts`: `userData` is `<the runner's data folder>/app`, set before the instance lock
  (A3.1, below), and the runner's bundle path is named once, `app/runner-bundle.ts`
  `RUNNER_BUNDLE`, which `main.ts`, `build/runner.mjs`, `build/app.mjs` and
  `build/package.mjs` read (A3.2). Its SHA-256 is written beside it (`digestOf`,
  `build/runner.mjs` `writeBundle`), inside `app.asar` in a packaged app, and
  `app/runner-host.ts` checks the bundle against it (`checkRunner`) as it is made and before
  each start (below, "The runner's bundle").
- `install/release.ts` `APP_SYSTEMS` and `appFile`; `check-release.mjs` requires each system's
  zip and lists it; `test/made-release.ts` writes stand-in zips, so the root trials and
  `runner/release.test.ts` check a release with them.
- `.github/workflows/platform-desktop-release.yml`: the `version`, `package-app` and `sign-app`
  jobs, `build` taking the zips, every job's version from `version`, the notes' install lines.
  `ci/guards/release-signing.test.ts` holds the new jobs to read access only, no environment
  while the kind is `ad-hoc`, the signing job installing nothing and its signer loading only
  `node:` modules, their matrices to `APP_SYSTEMS`, and the notes' zip name to `appFile`.
- `.github/workflows/platform-desktop-package.yml`, the package check, on every pull request
  that changes a file the app is built or checked from: the desktop's workspace, each file
  outside it that esbuild reports the app's bundles read (`stageApp`'s `inputs`: the contract,
  the sources, the sandbox runner's core, `protocol.ts` and its two `speaks` files), the
  workspace's install, the icon and the workflow (the same guard holds each to its paths); on
  `macos-15` (arm64) and `macos-15-intel` (x64), with `contents: read` alone, uploading and
  publishing nothing (the same guard holds it). Each check is a step of its own, run once the
  app is packaged whatever an earlier one said:
  1. the app signs ad hoc, `codesign --verify --deep --strict` passes, and `codesign
     --display` says `Signature=adhoc` (`sign-app.mjs`);
  2. the packaged binary's fuses are the table's, fuse for fuse, `RunAsNode` off among them
     (`test/packaged.mjs fuses`,
     `@electron/fuses`' own reader, which its CLI's `read` prints);
  3. `app.asar` lists exactly the staged files, the runner's bundle is its only unpacked file,
     that file is the bytes `build()` makes, and it passes the app's own `checkRunner` against
     the SHA-256 in the archive, where `runnerAt` looks for both (`archive`, `@electron/asar`
     `listPackage`, at packager's own version and pinned beside it);
  4. the packaged app, launched with `--remote-debugging-port=0`, opens its window at
     `app://page/index.html` and paints the signed-out view with no console error, seen over
     CDP by Playwright's `connectOverCDP` (the `nodeCliInspect` fuse off refuses Playwright's
     own Electron launch, which passes `--inspect=0`), then quits on `SIGTERM` (`launch`)
     (corrected: since `untangle/device-install-macos-signed` the app's binary runs only as
     launchd starts it, so every check opens the app by `open`, and `launch` reads its launch
     constraint from its signature and, where SIP is on (not the hosted Macs), sees the
     binary's start by its own process refused, plain and as `--type=utility`; the app takes
     no argument, so `launch` sees it quit given `--renderer-cmd-prefix`, saying why, and,
     given none, say
     its page's first view, `signed-out` (the page's script asking through the preload,
     `window.ts`), and make its tray, then quit on `SIGTERM`; the page's text and console are
     no longer read on the packaged app, only by the end-to-end tests of a run from this
     tree).
     This checks the bundled ESM main in the archive, the page served from it, the hardened
     ad-hoc launch on each arch, and `grantFileProtocolExtraPrivileges` off. It runs on the
     runner's own home, which a hosted runner, new each job, has never run the app in: on a
     new `HOME` there is no login keychain, and the app's first keychain read, before its
     window, waited on a dialog nobody could answer (the first CI run, on both Macs), so no
     window opened and `SIGTERM` did not quit it;
  5. the window's process takes its instance lock at `<the runner's data folder>/app`
     (`user-data`: the first `SingletonLock` under a new home of its own).
- `test/app.e2e.mjs`: its launches no longer pass `--user-data-dir`, which `main.ts` now
  overrides; the kept sign-in and device files are read where the app keeps them.
- `ci/kit/layers.ts`: the app may take `dataFolder` and `deviceSystem` of the runner's layout;
  the desktop's build may take `RUNNER_BUNDLE`, `APP_SYSTEMS` and `appFile`, and the packager,
  the fuses, `electron`'s own data files, `node:child_process` and `node:os`.

### What the package check's runs showed

- A new `HOME` has no login keychain on a hosted Mac, and the app's first keychain read
  (`app/keychain.ts`, before its window) then waits on a dialog nobody answers: no window, and
  no quit at `SIGTERM`. So the window opens on the runner's own home (step 4), and the lock
  check, on a new home, stops the app with `SIGKILL` once it has read the lock (step 5).
- On macOS, Electron's default `userData` is under the account's home directory, not `$HOME`;
  the runner's folder (`dataFolder`) follows `$HOME`, as Node's `homedir()` does. With
  `userData` at Electron's default (mutation M1), the lock was not under the check's home at
  all. For a real user the two homes are one.
- An arm64 app whose signing was skipped (mutation M2) still launched unquarantined: packager
  leaves the linker's ad-hoc signature on the main binary. Step 1 refuses it (`codesign
  --verify --deep --strict`: "code has no resources but signature indicates they must be
  present" on arm64, "code object is not signed at all" on x64); step 4 does not.
- Mutations, each run once against its check: a fuse applied other than the table says, and
  `strictlyRequireAllFuses` removed with a fuse left out of the table, fail step 2 (locally,
  on an app packaged on Linux); `page/` left out of staging fails step 4, and `userData` at
  Electron's default fails step 5, on both Macs; signing skipped fails step 1 on both Macs;
  `check-release.mjs` not requiring the zips fails `runner/release.test.ts`; the PR workflow
  given `contents: write` or a `gh release` step fails `release-signing.test.ts`. The fuse
  table itself is the design's one statement of the fuses, so a change to it is a design
  change, held by review, not by a check.

### The runner's start from the archive (the research's open question)

Whether `utilityProcess.fork` can start a module inside `app.asar` was left open by the
research: Electron 45's `docs/api/utility-process.md` and `docs/tutorial/asar-archives.md` say
nothing of it. Electron's source, read on GitHub at `45-x-y` and not run, wraps Node's file
system for archives in every Node environment it starts (`lib/node/init.ts`, its
`wrapFsWithAsar`, run from the node bindings' preload), which suggests a utility process reads
the archive as the main process does. A reading of the source is not a promise of the docs,
and nothing here could run it (an Electron run in this session was refused by the permission
system), so it does not settle the question. The research's fallback is taken: packager's
`asar.unpack` keeps the runner's bundle in `app.asar.unpacked`, and `main.ts` starts it from
there, so the runner's start needs no archive support at all. The package check holds the
bundle there (step 3); the first live run starts it.

### The runner's bundle

`app.asar.unpacked` is outside what the asar integrity fuse covers (`app.asar` alone), and
macOS checks no resource seal of an ad-hoc app at launch, so the bundle there could be changed
after it was built and the app would still start it. So `app/runner-bundle.ts` stages the
bundle's SHA-256 inside `app.asar` (`out/device-runner.mjs.sha256`, read by Electron's own
`fs` as any file in the archive), and `runner-host.ts` checks the bundle's bytes against it as
the host is made, paired or not, and again before each start. A bundle that differs, or one
with no SHA-256, is never forked: the host stops for good and `main.ts` shows the error and
exits (Fact 8). A run from the tree has no archive: `npm run build:runner -w desktop` writes
the bundle and its SHA-256 side by side in `out/`, and the same check reads both there; with no
bundle built, the app runs no agents and says so in its log, as before.
`runner/host.test.ts` holds it (a bundle changed before the first start, unpaired; one changed
after it; one with no SHA-256), and the package check's step 3 runs the check on the packaged
files. Its launch (step 4) makes the host, so it reads the SHA-256 from the archive.

What it guards, signed ad hoc: a bundle changed by accident, a stale `out/` from an earlier
build, or a packaging step that staged the wrong bytes. It does not guard against a process
running as the user, for two reasons:

- The check reads the bundle, then `utilityProcess.fork` reads it again by path, so a writer
  that swaps the file between the two reads has its bytes started.
- The archive's own hash, which the integrity fuse checks it against, is in `Info.plist`, and
  macOS checks no seal of an unquarantined ad-hoc app at launch. So the same writer can rewrite
  `app.asar`, the staged SHA-256 included, and the hash in `Info.plist` together.

Both need a writer on the user's account, which, with `runAsNode` off (below), can still run
code as the app the second way, so the first widens nothing. Forking a checked copy would not
close the first: the copy would sit in a folder the same user can write. The boundary against
such a writer comes only with the signed path (a Developer ID signature the system checks),
owed below to `untangle/desktop-release-signed`. The runner fetched by digest into a place the
user cannot write is the protected install's (#5902, #5903): its runner comes from the
attested release, root-owned, and root starts it from the bytes it checked. For this keychain
runner it is a technical ceiling until the signed path (Fact 15): macOS gives an unsandboxed
app no folder its own user cannot write without an administrator's prompt, and a loader in
`app.asar` that evaluates checked bytes would still sit in a file the same writer can rewrite
with its hash (`device-install.md`, "The runner by digest").

### `runAsNode` off

`untangle/device-node` (`device-node.md`) turned the fuse off. The app carries the release's
pinned Node (`install/runtime.ts` `NODE_RELEASE`, the protected install's) at
`TinyAssets.app/Contents/Helpers/node`, signed with the protected install's runtime
entitlements; the app's host hands it to the runner as `layout.node`, and starts the runner on
a PATH with its folder first, as the helper does for its runner. So the hooks never run on the
app's binary, and `ELECTRON_RUN_AS_NODE=1 /Applications/TinyAssets.app/Contents/MacOS/TinyAssets
-e …` starts the app instead of running the script (the package check's step 7): no process of
the user's runs a script as the app's code, which the keychain grants "TinyAssets Safe
Storage" to (corrected: since `untangle/device-install-macos-signed` the binary runs only as
launchd starts it, so with SIP on that start is refused by the kernel, and the check opens the
app with that env by `open`).

What remains, signed ad hoc: the app is the user's own files, so a writer on the user's
account can still run code as the app by rewriting `app.asar` with its `Info.plist` hash, or
in its runner's utility process by swapping the runner's bundle ("The runner's bundle"); and
can replace `Contents/Helpers/node`, whose code the runner's hooks and engines then run as the
user, which that writer already is. A keychain-kept device holds no rule kind for such code to
skip (`store.ts`). The boundary against that writer is the signed path
(`untangle/desktop-release-signed`) and, for ruled runs, the protected install, whose Node and
runner are root's.

### Found while reading, fixed here (Fact 17)

- **A3.1, the instance lock and the runner's folder were keyed on different names.** Electron
  scopes the instance lock to `userData`, named by the app's name (a run from the tree is
  `@tinyassets/desktop`, the packaged app `TinyAssets`), while `dataFolder` gives both runs
  one runner folder; and packaged as `TinyAssets` on macOS, `userData` was the runner's root,
  Chromium's profile beside `workspace/` and `engines/`. Two instances could have run two
  runners over one layout. `main.ts` now sets `userData` to `<dataFolder>/app` before the
  lock, so one name decides both. A Windows computer now stops at that line, where
  `deviceSystem()` refuses it (`untangle/device-windows`), before it could take a lock no
  runner's folder backs; no Windows build is made.
- **A3.2, the runner's bundle path depended on the source tree's layout**
  (`import.meta.dirname/../out`). It is named once (`RUNNER_BUNDLE`), and the build writes
  that layout.
- **A3.5, the founder's macOS ask was out of date:** it asked for a 99 USD membership that has
  been active since before 2026-09-03. Corrected in `desktop-app.md`: no spending, a Developer
  ID Application certificate from the Account Holder.
- A3.3 is `runAsNode` (above, `untangle/device-node`), and A3.4, the device report's
  release and the floor for the app's own runner, is the version feed's (owed below).

## The founder's install (once this is merged and the founder says go)

Corrected by `untangle/desktop-release-signed`: the release now signs Developer ID and has it
notarized, so its first install is the signed one, by a browser download or the line in step 2
(`desktop-release-signed.md`, "The founder's steps"); steps 5 and 6 are an ad-hoc app's only.

1. On the founder's go, the coordinator dispatches "Platform desktop release (manual,
   founder-approved)" on `main`. It publishes the next `desktop-v` release, `desktop-v2` if
   none comes before it: the protected install and the app.
2. In Terminal:

   ```sh
   cd ~/Downloads
   a=$(uname -m); [ "$a" = x86_64 ] && a=x64
   r=https://github.com/TinyAssets/TinyAssets/releases/download/desktop-v2
   curl -fLO "$r/TinyAssets-darwin-$a.zip"
   rm -rf /Applications/TinyAssets.app
   ditto -x -k "TinyAssets-darwin-$a.zip" /Applications
   open /Applications/TinyAssets.app
   ```

   `ditto` merges into an app already there, keeping files the new one no longer has, so the
   old one is removed first. Optional, with the GitHub CLI, before `rm`:
   `gh attestation verify "TinyAssets-darwin-$a.zip" -R TinyAssets/TinyAssets`.
3. For ruled or hooked runs, also install or upgrade the protected install from the same
   release (`curl -fLO …/desktop-v2/tinyassets-install && sudo sh tinyassets-install`, as
   `device-root-install.md` says), so its helper and the app are one release.
4. Open TinyAssets, sign in in the browser, choose Pair, and approve in the TinyAssets web app.
   Where the protected install runs, first check that the key on the approval page is the one
   the installer printed.
5. Only if the app was downloaded in a browser instead: open it once, then System Settings >
   Privacy & Security > Open Anyway (within about an hour), and the login password, leaving
   Gatekeeper on. If no Open Anyway appears, use step 2.
6. After a later release, macOS may ask once to let TinyAssets use "TinyAssets Safe Storage" in
   the keychain: enter the login password and choose Always Allow. Deny signs the app out (and
   a keychain-kept pairing must be redone), and the app says so.

## Owed

- [x] ~~The first packaged install, on the founder's Mac, by the steps above: no Gatekeeper
  step, `codesign -dv /Applications/TinyAssets.app` saying ad hoc, signed in, quit and opened
  again still signed in, pairing showing the link online, one run reaching the device's runner
  (its start from `app.asar.unpacked`), and every prompt macOS showed recorded, with `xattr -l`
  on the zip showing no quarantine (`live:` the founder's first packaged install, 7b's start).~~
  Re-scoped by `untangle/desktop-release-signed`: no ad-hoc app was ever released, and the
  release now signs Developer ID, so the first packaged install is the signed one, owed
  `live:` in `desktop-release-signed.md` with the same checks but `codesign -dv` naming the
  Developer ID and the download quarantined.
- [ ] Linux: `package-app` for `linux-x64` and `linux-arm64`, a `.deb` built with `dpkg-deb`
  (`chrome-sandbox` 4755 and an AppArmor profile, as Ubuntu 24.04 requires), and its launch
  check on Ubuntu (`untangle/desktop-release-linux`).
- [ ] The app's own version feed: the app reads the doors' release list and shows its release,
  the helper's and any newer one with the install line; `release` in the app runner's report;
  the owner's floor for a device below `min_release` (A3.4), after
  `untangle/device-release-updates` lands the list (`untangle/desktop-version-feed`).
- [x] ~~The signed path, on the founder's Developer ID certificate: `sign-app` in `production`
  with the `developer-id` kind, notarization and stapling, the install words a browser
  download, then the helper installing and updating the app (`release.json` gains `app`).
  The package check proves the second gap of "The runner's bundle" closed: rewriting a signed
  build's `app.asar`, staged SHA-256 and `Info.plist` hash together is refused, at the write or
  at launch (`untangle/desktop-release-signed`, with `untangle/device-install-macos-signed`).~~
  Built in `untangle/desktop-release-signed` (`desktop-release-signed.md`): `sign-app` in
  `app-store` with the `developer-id` kind, notarized and stapled, the notes wording a browser
  download; the package check refuses that rewrite by the seal (`codesign`), and the release,
  on the Developer ID app, also by Gatekeeper's assessment. Owed anew there: the first signed
  release and the refusal at the write on the founder's Mac (`live:`), and the helper
  installing the app (`untangle/device-install-macos-signed`).
- [x] `runAsNode` off, the first half of the open line below: the app carries the release's
  own Node, `layout.node` and the engines' `node` point at it, and the fuse table and its check
  change with it (`untangle/device-node`, #6006, `device-node.md`).
- [x] ~~`runAsNode` off: the app carries the release's own Node, `layout.node` and the engines'
  `node` point at it, and the fuse table and its check change with it. In the same branch, the
  runner a device starts is fetched by digest into a place the user cannot write and forked
  from the bytes that were checked, so a writer on the user's account can no longer swap it
  between the check and the fork ("The runner's bundle") (`untangle/device-install`).~~
  Closed: `runAsNode` off by #6006 (`device-node.md`); the protected install's runner is
  fetched by digest, root-owned and forked from the checked bytes (#5902, #5903); the
  keychain runner's was not built, a stated ceiling (Fact 15) until the signed path, owed
  on the next line (`device-install.md`, "The runner by digest").
- [x] ~~On a signed build, the first gap of "The runner's bundle" closed too: the package
  check refuses a `device-runner.mjs` swapped between `runner-host.ts`'s check and the
  fork, the bundle sealed inside the signed app or forked from the checked bytes
  (`untangle/desktop-release-signed`).~~ Built in `untangle/desktop-release-signed`: the bundle
  is sealed inside the signed app, and the package check refuses it swapped
  (`packaged.mjs sealed`). The write refused on the founder's Mac is owed `live:` there.
- [ ] Windows: a build only with a Windows runner and a signing identity, since Smart App
  Control blocks an unsigned app with no override (`untangle/device-windows`).
- [ ] At the cutover, the site's desktop link pointed at the release page and the repository's
  releases made immutable once nothing uploads `--clobber` (`untangle/shells-cutover`).

## Sources (read 2026-12-09)

- Electron 45 (`45-x-y`): `docs/tutorial/fuses.md` and `build/fuses/fuses.json5`,
  `docs/tutorial/code-signing.md`, `docs/tutorial/updates.md`, `docs/api/app.md` (`userData`,
  the instance lock), `docs/api/utility-process.md`, `docs/tutorial/asar-archives.md`,
  `lib/node/init.ts`; the security checklist, item 19:
  https://www.electronjs.org/docs/latest/tutorial/security
- `@electron/packager` 20.3.0, `@electron/fuses` 2.1.3, `@electron/osx-sign` 2.7.2 (its
  signing order), playwright-core 1.63.0 (its Electron launch passes `--inspect=0`).
- Apple: "Open apps safely on your Mac" (https://support.apple.com/en-us/102445), the Big Sur
  Universal Apps notes (ad hoc is enough on Apple silicon), TN3127 (an ad-hoc signature has no
  stable designated requirement).
- Eclectic Light, "How can you run code that hasn't been notarised?" (2026-08-11, macOS 26.6.1):
  https://eclecticlight.co/2026/08/11/how-can-you-run-code-that-hasnt-been-notarised/
- Microsoft Support, "What is Smart App Control?" (support.microsoft.com): "There is
  currently no way to bypass Smart App Control protection for individual apps".
- GitHub-hosted runners (`macos-15` arm64, `macos-15-intel` x64):
  https://docs.github.com/en/actions/reference/runners/github-hosted-runners
