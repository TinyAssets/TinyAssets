# desktop-app as built (2026-11-29)

`untangle/desktop-app`, the first slice of PL6 (`tasks.md` Step 5's placement block; ADR-040
decision 8): the desktop app's research, then its shell and its sign-in through the
platform's own auth session, a signed-in window that shows the owner's state read-only, and
tests that run headless in CI. Pairing, the runner, keep-awake, folder grants and the release
(signing, notarization, auto-update) are each owed below with their branch.

The founder, 2026-11-28: the desktop app comes before the cutover; it is Morphy-like (an app on
the user's computer that runs agents locally and uses the device well); when the computer is
on, runs may go there; rules on the computer are allowed and the app says so; users should not
need code mode or "always allow" for basic steps. The order of places is the vendor's cloud
agent on the user's subscription, then the device, then our sandbox (ADR-040 decision 1).

## What the repository held before this PR

- **`desktop-app/`** (repository root): an Electron 43 shell whose window loads
  `https://tinyassets.io/app`, today the old stack's app. Its sign-in opens the system browser
  and returns through a custom scheme, `tinyassets-desktop://auth`, with an opaque reference the
  old app redeems. It packages with electron-builder (NSIS and zip, dmg, AppImage) and carries
  electron-updater on a generic GitHub-release feed (`desktop-chat-latest`), never published.
  Two workflows build it: `desktop-chat-app.yml` on main pushes, unsigned, and
  `desktop-chat-release.yml`, a manual signed Windows release that needs signing secrets no one
  has provisioned. `docs/concerns/2026-10-01-desktop-chat-app-has-no-build.md` records that
  state. Its hardening is worth keeping and is kept in spirit: one navigation policy on every
  web contents, `shell.openExternal` for https only, every web permission refused, one instance.
- **`tinyassets/desktop/`**: the old stack's Python tray host, deleted at the cutover.
- No Tauri, Wails or other shell: `platform/contract/guards/test-data/gitignore/community/Tauri.gitignore`
  is a gitignore test's data.
- Nothing in `platform/` for a desktop app.

So the platform's desktop app is new code in `platform/desktop/`. `desktop-app/` stays until
the cutover, since it serves the old stack's live app until the routes move, and goes then
(owed below).

## Research (Fact 14)

Every source read 2026-11-29 unless it says otherwise; "undated" means the page shows no date.

### 1. The framework, judged on what our users need

The decisive need is the device runner (PL3's core, PL5's device shell): it is TypeScript on
Node, the same core the sandbox runs. The app must host it, launch the user's own signed-in
CLIs as the user, keep the computer awake by the owner's setting, live in the tray when the
window is closed, and grant folders one at a time.

| Need | Electron 45 | Tauri 2 |
|---|---|---|
| Host the runner core (TypeScript on Node) | In process: the main process is Node 24.22 (measured here: `process.versions.node` under Electron 45.3.2), and it loads `.ts` by Node's type stripping with no build step | A Rust core; Node is a sidecar binary the app bundles and spawns, `externalBin` [T2], so the runner is a second runtime the app ships anyway |
| Keep awake | `powerSaveBlocker`, `prevent-app-suspension`: "Keeps system active but allows screen to be turned off" [E1] | A plugin or OS calls of our own |
| Tray, background | `Tray`, and the app outliving its window | Tray built in |
| Folder grants | `dialog.showOpenDialog` in the main process | Its dialog plugin |
| Auto-update | update.electronjs.org, free for a public GitHub repo publishing to GitHub Releases, macOS builds signed [E2]; or a static feed | Its updater, whose own signing key "cannot be disabled" [T3] |
| Signing, notarization | macOS: the Apple Developer Program and notarization; Windows: Azure Artifact Signing, "the cheapest option", or an EV certificate on hardware [E3] | The same OS requirements |
| Footprint | Chromium and Node ship with the app (on the order of 100 MB installed) | Smaller: the WebView is the system's, "dynamically linked at runtime" [T1], but the Node sidecar adds its own size back |
| Headless CI on Linux | Playwright's Electron support, experimental, Electron 21+ [P1], with Playwright 1.63.0 the platform already pins; the window runs with no display (`--ozone-platform=headless`, measured here) | WebDriver through `tauri-driver` |
| Store distribution | Microsoft Store takes a signed Win32 installer it does not re-sign, and pushes no updates [M1]; the Mac App Store needs the App Sandbox [E4], under which a helper inherits the sandbox and user files come only through user-selected entitlements, so it cannot run the user's own CLIs over their own folders as the runner must | The same store rules |

Wails (Go) and Neutralino share Tauri's system-WebView trade with no Node in process; Flutter
and .NET MAUI would be a second UI stack and a second runtime for the runner. Morphy itself ships
for Windows, macOS 13+ and Linux (.deb and AppImage) and says nothing of its stack [M2].

**Chosen: Electron**, as `tasks.md` names it, because the runner core runs in its main process
as it is: one runner for the sandbox and the device, never a port or a sidecar. The cost is the
footprint. Direction 7's stores are Google Play, the App Store and the agents' connector
directories, none of them a desktop store, so the desktop app ships as a direct download
(Developer ID and notarization on macOS, signed installers on Windows), and the Microsoft Store
can list the same signed installer later. The Mac App Store is not a fit (above).

Electron 45.3.2 (2026-11-13) is the newest release at least two weeks old; 45.5.0 came
2026-11-24. Electron 45 fetches its binary at its first launch, not at `npm install`
("Downloading Electron binary..." on the first run, measured here), so every other leg's
`npm ci` pays nothing for it.

### 2. The sign-in, through the platform's own auth session

- **The platform's session is the doors' authorization server**, not AuthKit directly: the
  issuer is the doors' own origin, and AuthKit is only its upstream sign-in, returning to the
  doors' one callback (`doors/src/oauth.ts`, `authorize.ts`). Every MCP client already signs in
  that way. So the desktop app is one more client of the doors, and nothing changes at WorkOS.
- **RFC 8252** [R1]: "native apps MUST NOT use embedded user-agents to perform authorization
  requests" (§8.12), so the owner signs in in their own browser, with their own password
  manager and sign-ins; "The authorization server MUST allow any port to be specified at the
  time of the request for loopback IP redirect URIs" (§7.3); "the use of localhost is NOT
  RECOMMENDED" (§8.3); and for private-use schemes, "multiple apps can typically register the
  same scheme" (§8.1).
- **AuthKit's own desktop guidance**: WorkOS's Electron post (2026-08-13) uses a custom scheme,
  `workos-auth://callback`, registered in the WorkOS dashboard, keeps the refresh token in the
  main process ("The refresh token never leaves the main process"), and refuses to store tokens
  in plain text when `safeStorage` is unavailable [W1]. Its CLI guide uses a loopback
  `http://127.0.0.1:<port>/callback` [W2]. Both are for an app whose authorization server is
  AuthKit; ours is the doors, so the redirect is registered with the doors.
- **Loopback, chosen over a custom scheme.** A custom scheme on a desktop OS can be registered by
  any other app, and is registered only by an installed build (the old shell set it only when
  packaged), so a development run and the CI test could not use it. A loopback port is bound by
  this app for one sign-in, behind PKCE S256 and a state of its own, and the doors' provider
  (Workers OAuth Provider 1.2.4) already matches a loopback redirect on any port
  (`doors/test/hardening.test.ts`, "loopback clients' grants").
- **A first-party client.** The desktop app's document is `/oauth/clients/desktop.json` on the
  doors, its one redirect `http://127.0.0.1/signed-in`, beside the web app's
  (`contract/identity.json` `first_party.clients`). Its token is for the owner's own surface
  (`/app`), as the web app's is, with no consent page; a first-party client never gets an MCP
  token, and an outside client never a first-party one (unchanged).
- **What the token can do.** A native request carries no `Origin`, so no owner session rides it
  (`doors/src/session.ts`): the app reads the owner surface and widens nothing. Editing an
  agent's files stays in the owner's web app (Direction 3), which the window opens.
- **No session in the owner's browser.** A first-party sign-in opens the owner's session and
  sets its `__Host-ta-owner` cookie only when its redirect is on the one public origin
  (`session.ts` `sessionLandsAt`), so the desktop app's sign-in opens none: a session it could
  never present or close would outlive its sign-out (`app.ts` `signOut` closes the presented
  session only), and in a browser already holding the web app's it would replace that cookie,
  so the web app's sign-out would close the desktop's session and leave its own open (review
  round 1). Chosen over the two other shapes the review named: `ours(redirectUri)` is the
  apex and every subdomain, wider than the cookie serves, since `sessionOf` takes it only from
  an `Origin` byte-equal to the one origin, and `__Host-` binds it to that host; a field of the
  first-party table would be a second statement of what each client's redirect already says,
  free to disagree with it. The rule is the cookie's own, beside its other rules.
- **Keeping the sign-in.** Electron's `safeStorage` keeps it in the OS keychain (macOS Keychain,
  Windows DPAPI, the Linux desktop's secret store); its synchronous calls are deprecated and
  leave in Electron 46, so the async ones are used; on Linux with no secret store it falls back
  to `basic_text`, "a hardcoded plaintext password" [E5], so there the sign-in is not kept and
  the window says so. A kept sign-in the keychain cannot open (its entry reset or removed, a
  profile moved to a computer whose key differs, a file cut short) is removed and the app opens
  signed out, saying so; one whose seal `decryptStringAsync` says to renew (`shouldReEncrypt`,
  a rotated key [E5]) is sealed again at once. A keychain that refuses once (a denied prompt)
  costs the owner one sign-in, never an app that cannot start. Keeping is for the next start,
  never this one: a seal the keychain refuses (locked, its prompt refused) or a write that fails
  leaves the sign-in held in memory, sealed again at its next renewal (`account.ts` `#keep`).
- **Renewal.** Only the token endpoint's `invalid_grant` means the doors no longer know the
  refresh token (RFC 6749 §5.2 [R2]: "invalid, expired, revoked"), so only it forgets the kept
  sign-in (`signin.ts` `SignInEnded`); every other refusal (a `5xx`, a `429`, the maintenance
  gate's `503`) keeps it and the window shows the doors' words, as a network failure does. An
  answer is read as JSON only when its media type says so (`signin.ts` `json`): an edge's HTML
  `502` or `504` in the doors' place is shown by its status.
- **The network.** Every request goes through `net.fetch`, Chromium's stack: "Automatic
  management of system proxy configuration, support of the wpad protocol and proxy pac
  configuration files" [E6], as the owner's browser has.

### 3. Where the code lives, and how CI builds and tests it

- `platform/desktop/`, a workspace. Its code is in `app/`, not `src/`: the platform's source
  guards read every workspace's `src/` as a Worker's or a Worker's import (`ci/kit/sources.ts`
  `workerSources`, the module-state guard), and the desktop app is an Electron process. The
  layer table names it ("the desktop app": its own files and the contract).
- The main process is TypeScript loaded as it is; the preload is CommonJS, since "Sandboxed
  preload scripts can't use ESM imports" [E7]; the window's page is plain script served from
  the app's own `app://page/` scheme, not `file:` (Electron's checklist item 18 [E8]).
- An ESM entry may not `await` ready at its top under Playwright's loader: measured here, the
  launch hangs, since ready waits for the entry to finish loading. The entry continues from
  `whenReady` instead, and says why.
- The end-to-end test (`test/app.e2e.mjs`, `npm run test:app -w desktop`) runs the real app in
  Electron through Playwright, signing in at the real doors in workerd. The harness that starts
  the doors moved out of the owner app's test into `doors/test/e2e-doors.mjs`, which both use. A
  second Electron process, on a profile of its own, stands in for the owner's browser. It runs
  with no display and without Chromium's OS sandbox (a root user and a CI runner's user
  namespaces refuse it); the window's renderer sandbox is unchanged. No CI runner has a
  keychain, so the kept sign-in's runs load a stand-in for `safeStorage` into the app's main
  process before its entry (`test/keychain.cjs`, by Electron's `-r`): the app holds no test
  hook. 45 s on the build host. It is a `platform-checks` leg.
- The guards (`guards/security.test.ts`, `npm run test:guards -w desktop`) hold Electron's
  security checklist [E8] in the source: no switch turns a protection off, the page makes no
  markup from text, and nothing loads or hands the system an address the app did not build. A
  `platform-tests` leg: one more runner's setup a run, in parallel.
- CI builds no installer in this slice: packaging, signing and updates are one PR (owed).

### 4. Checked against the Direction

- **1 and 2**: the app holds no provider code and no engine; it is where the user's own
  unmodified CLI will run (PL5). It signs in at the one door as a first-party client, a fact in
  `identity.json`.
- **3**: no feature editor. The window shows the owner's plan and runs read-only, and "Open
  TinyAssets" opens the owner's web app for everything else.
- **7**: the stores Direction 7 names are mobile and the connector directories; the desktop app
  ships as a signed direct download (founder asks below).
- **8**: the app is optional. Every hosted surface works with it closed, and it needs no host of
  ours but the doors.
- **ADR-040 decision 8**: "Rules are allowed there", and the app says so plainly. No rule runs in
  this slice, so the words come with the runner (owed). So does the founder's "no code mode or
  always allow for basic steps", which is the runner's permission set on the device.

## As built

- `contract/identity.json`: `first_party` is the resource and its clients, `web` and `desktop`,
  each its document and redirect. `contract/src/identity.ts` names `DESKTOP_CLIENT` and
  `DESKTOP_REDIRECT`.
- The doors: `config.ts` `FIRST_PARTY_REDIRECTS`, the one table of first-party clients, and
  `firstPartyClient(id)`, which every check that asked `FIRST_PARTY_CLIENTS.includes` now asks;
  `doors.ts` serves each client's document from it. `authorize.ts` `granting` opens the owner's
  session only where `session.ts` `sessionLandsAt` says the sign-in lands.
- `platform/desktop/app/`: `signin.ts` (the loopback sign-in and renewal), `account.ts` (the
  sign-in the main process holds, kept in the keychain or not at all; reads of the owner
  surface, renewed once on `401`, one renewal for concurrent reads; sign-out through
  `session/close`, which ends this app's grant alone), `window.ts` (the window, its scheme, its
  lock-down, its calls answered only to its own page), `main.ts`, `preload.cjs`, `page/`.
- Tests: the doors' (`app-routes.test.ts`, the desktop sign-in on a loopback port in the web
  app's browser, opening no session and leaving the web app's cookie as it was, its renewal and
  its sign-out leaving the web app signed in; `hardening.test.ts`, each first-party document, no
  MCP token for either, and the desktop redirect on any port but no other host, path or
  scheme), the desktop app's end to end (with no keychain, and with one: an unreadable kept
  sign-in forgotten at launch, a kept one opening the app signed in, a rotated seal sealed
  again, one the keychain refuses to seal again still opening signed in, a transient refusal,
  an edge's HTML `502` at renewal or at a read, and the doors out of reach keeping it, a revoked
  one forgotten at renewal) and its guards.
- Mutations run: the loopback's state check removed fails the end-to-end test (a forged return
  is taken); the desktop client dropped from the first-party table fails the three doors tests;
  an unreadable kept sign-in thrown again at launch fails the keychain runs; every renewal
  failure forgetting the sign-in fails three; `shouldReEncrypt` ignored fails one; no
  `SignInEnded` fails the revoked one; the session opened for every first-party sign-in fails
  the doors' desktop test and the end-to-end browser's cookie check. Round 2's: a failed seal
  thrown again fails the locked keychain's test; the token answer or the read parsed as JSON
  whatever its type fails the edge's `502`.

## Untangle check

Found and fixed:

- The first-party client was one constant read in five places (`FIRST_PARTY_CLIENTS.includes`
  in the authorization, the owner surface, the binder and the test support, and the document
  served by `url.href === WEB_CLIENT`): a second client would have been a second copy in each.
  Now one table and one predicate.
- The owner app's end-to-end test held the doors' harness inside it: a second app signing in at
  the doors would have copied it. It is one module, `e2e-doors.mjs`, with the hand-off hosts
  named once.
- The window's page painted whichever view answer came back last, so a sign-in's failure could
  be painted over by an older answer (found by the test). Only the latest render paints, and a
  failure is kept until the owner's next act instead of being consumed by the first read.
- Review round 1 (2053d6a2): every first-party sign-in opened an owner session, so the desktop
  app's opened one in the owner's browser that it could never close, and could replace the web
  app's cookie. The session now follows from where the sign-in lands (`sessionLandsAt`, above),
  with no client named.
- Review round 1: a kept sign-in the keychain could not open made the app exit at every launch,
  and any refused renewal (a `503` too) forgot the kept sign-in. Now an unreadable one is
  forgotten with the window saying so, and only `invalid_grant` forgets at renewal (above);
  `shouldReEncrypt` is honoured. The desktop redirect's matching is pinned in the doors' tests.
- The end-to-end test's stand-in browser ran on Electron's default profile, shared by every run
  on the host, so a cookie another run left was in its jar (found by this round's cookie
  check). It has a profile of its own.
- Review round 2 (8b8d39d8): a re-seal the keychain refused threw out of `Owner.open`, so the
  app could not start though the sign-in had opened, and an answer that was not JSON showed a
  parser's words. Keeping is now never a condition of this start (`#keep`), and only a JSON
  answer is read as one.

Left, with reasons:

- The window's byte formatting is the owner app's `bytes` written again: the two pages are
  separate apps with no shared module, and the function has no reason to change with either.
- The kept sign-in runs on CI against a stand-in keychain (`test/keychain.cjs`): a real one's
  seal, and its refusals, are owed live below.

## Founder asks (none made; no spending, accounts or certificates in this PR)

- **macOS (no spending):** the Apple Developer Program membership [A1] is already active
  (checked 2026-09-03, renewal 2027: `docs/ops/mobile-launch-handoff.md`,
  `device-root-install.md` §3). The ask is a Developer ID Application certificate, which only
  the Account Holder can create, stored as secrets, and whether the `app-store` environment's
  App Store Connect key may notarize (`desktop-release.md`). Until then the app is signed ad hoc
  and installs by a Terminal line, and update.electronjs.org will not serve macOS [E2].
- **Windows:** a code-signing identity: Azure Artifact Signing (Basic or Premium SKU, open to
  some countries only) [E3][M3], or an EV certificate on hardware or a cloud HSM. Without it,
  SmartScreen warns at every install. The old shell's `DESKTOP_WIN_CSC_*` secrets were never
  provisioned.
- **Microsoft Store (optional):** an individual or company Partner Center account, free since
  2025 and 2026 [M4]; it lists the same signed installer.
- **Linux:** nothing to buy: AppImage and .deb ship unsigned.

## Owed

- [x] Pairing this computer: the device code approved in the owner's app, the device key kept in
  the app's keychain, presence on the hibernating socket (`untangle/device-door`, PL4).
  The doors' and the object's half; the app's own is owed in `device-door.md`.
- [x] The runner hosted by the app: the device shell over PL3's core in an Electron utility
  process, launching the user's own signed-in CLIs; the words that the owner's rule files are
  editable on this computer; basic steps needing neither code mode nor "always allow"
  (`untangle/device-runner`, PL5). Done in `device-runner.md` (#5881, #5885), whose open
  lines are the live cross-place resume and Windows.
- [x] Keep awake by the owner's setting (`powerSaveBlocker`), and the tray, so closing the
  window leaves a run going (`untangle/desktop-keep-awake`). Done in `desktop-keep-awake.md`.
- [x] ~~A device run confined by the operating system to its own paths (its agent's folder,
  rule files included, its home, the engines read only, its temp folder, the loopback
  forwarder), so "other local folders are off until granted" (ADR-040 decision 8) holds: today
  a device run's CLI reaches all the user's files. Seatbelt on macOS, Landlock on Linux; a
  computer that cannot be confined takes no device runs and says so (Fact 8). Why, and the
  research so far: `device-confine.md` (`untangle/device-confine`). It lands before the folder
  grants below, each of which then joins the run's confinement.~~ Done on macOS
  (`untangle/device-confine`, `device-confine.md` §9): the whole `workspace/` and the run's
  home, IP kept and local IPC closed; a computer that cannot be confined takes no runs.
  Owed there: Linux (`untangle/device-confine-linux`) and `live:` the founder's first device
  run. The confined Claude Code trial, with the keychain's answer asserted, is done
  (`untangle/device-confine-trial`, `device-confine.md` §10).
- [x] Folder grants one at a time, through the system's folder picker, never synced or counted
  (`untangle/desktop-folders`). Done on macOS (`desktop-folders.md`); owed there: the agent
  told which folders it has (`untangle/desktop-folders-told`) and `live:` the founder's first
  device run.
- [x] The release: packaging (Electron Forge or electron-builder, researched there), Electron's
  fuses (checklist item 19), signing and notarization once the founder's asks above are
  answered, updates (update.electronjs.org or a static feed), a CI build of each installer, and
  the app's own version feed (`untangle/desktop-release`). Done for macOS, signed ad hoc
  (`untangle/desktop-release`, `desktop-release.md`); Linux, the version feed and the signed
  path are owed there, each with its branch.
- [ ] The old shell retired: `desktop-app/`, `desktop-chat-app.yml`, `desktop-chat-release.yml`
  and their concern deleted, and the site's desktop link (`WebSite/site-react/lib/site.ts`
  `desktopSource`, its brand-parity test) pointed at `platform/desktop/`, in the cutover's
  manifest (`untangle/shells-cutover`).
- [ ] The kept sign-in, on a computer with a real keychain: signed in, the app quit and opened
  again, still signed in, the app's keychain entry removed and the app opening signed out and
  saying so, and a sign-out leaving nothing in the keychain (`live:` the founder's first run on
  their own computer).

## Sources

- [A1] https://developer.apple.com/programs/whats-included/ and an Apple DTS answer,
  https://developer.apple.com/forums/thread/746992 (undated): 99 USD a membership year;
  "there's no additional fee for notarisation".
- [E1] https://www.electronjs.org/docs/latest/api/power-save-blocker (undated).
- [E2] https://www.electronjs.org/docs/latest/tutorial/updates (undated): update.electronjs.org
  needs macOS or Windows, a public GitHub repository, builds on GitHub Releases, and builds
  "code-signed (macOS only)".
- [E3] https://www.electronjs.org/docs/latest/tutorial/code-signing (undated): Azure Artifact
  Signing "the cheapest option for code signing on Windows", "currently limited to developers in
  certain countries"; EV certificates since June 2023, on compliant hardware.
- [E4] https://www.electronjs.org/docs/latest/tutorial/mac-app-store-submission-guide (undated):
  "Apps submitted to the Mac App Store must run under Apple's App Sandbox"; `autoUpdater`
  disabled there.
- [E5] https://www.electronjs.org/docs/latest/api/safe-storage (undated).
- [E6] https://www.electronjs.org/docs/latest/api/net (undated).
- [E7] https://www.electronjs.org/docs/latest/tutorial/esm (undated).
- [E8] https://www.electronjs.org/docs/latest/tutorial/security (undated), its checklist of 20.
- [M1] https://learn.microsoft.com/en-us/windows/apps/distribute-through-store/how-to-distribute-your-win32-app-through-microsoft-store
  (undated): unpackaged EXE and MSI apps, signed, not re-signed by the Store.
- [M2] https://get.appmorphy.com/ (undated).
- [M3] https://learn.microsoft.com/en-us/azure/artifact-signing/overview (2026-01-02).
- [M4] https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/
  (2025-09-10), and Microsoft's company-account change (May 2026, as reported).
- [P1] https://playwright.dev/docs/api/class-electron (undated): "experimental support for
  Electron automation", Electron v21+.
- [R1] https://www.rfc-editor.org/rfc/rfc8252 (October 2017).
- [R2] https://www.rfc-editor.org/rfc/rfc6749#section-5.2 (October 2012): `invalid_grant`, "The
  provided authorization grant ... or refresh token is invalid, expired, revoked".
- [T1] https://v2.tauri.app/concept/process-model/ (undated).
- [T2] https://v2.tauri.app/develop/sidecar/ (undated).
- [T3] https://v2.tauri.app/plugin/updater/ (undated).
- [W1] https://workos.com/blog/add-authentication-to-your-electron-app-in-three-calls
  (2026-08-13).
- [W2] https://workos.com/blog/how-to-add-enterprise-sso-to-your-cli (undated).
