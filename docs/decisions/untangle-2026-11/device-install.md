# untangle/device-install as built (2026-12-09)

`untangle/device-install`, owed by `device-shell.md` §9.4 (and through it by
`device-runner.md`, `device-run.md` and `desktop-release.md`): the device's engines, their
sign-ins, the app's own Node, the capacity setting and the runner's bytes by digest. The
research came first (Fact 14), read from `main` at `ce8170b33` (#6005). It split the branch
into three PRs and two later branches; this is its PR A, the engines installed from the app's
window with no npm and no install script. B, C and D, and the rest, are owed below with their
branch.

## The research, in brief

- **The protected install already holds the root-owned half** (#5897, #5899, #5902, #5903,
  #5914): its runner comes from the attested release, root-owned, checked at each start and
  started by root from the checked bytes; its engines are installed by `npm ci` from each
  record's lock under a root-owned `engines/`. What was not built was everything in the app
  itself: an engine install, a vendor sign-in, the app's own Node and a window for them.
- **The 7b device is the keychain one**: its runner in the app's utility process, its engines
  under `~/Library/Application Support/TinyAssets/engines/<id>`, the user's. That is the honest
  place in that mode: a keychain device names no `parent_tier`, so it holds no rule a writer as
  the user could skip, and that writer can already run code as the app while `runAsNode` is on.
- **The four locks** (`sources/locks/<id>/package-lock.json`): the research read five of
  their tarballs as ustar regular files alone, and took that for all of them, which was wrong
  for pi's (below, "The tarballs' shapes"). Only Claude Code's install script matters: its
  `postinstall` links the native package's `claude` over a stub, which the package check's
  mutation showed does not run (spawned, `ENOEXEC`).
  Gemini's two scripts are optional native builds the CLI runs without; pi's are a no-op `echo`
  and a version warning; Codex has none. Each lock's musl twins share their glibc package's
  `os` and `cpu`, so a filter by those alone takes both.
- **The tar reader is our own**: node-tar's current line shipped five releases in the week to
  2026-12-09, none two weeks old, and a reader of exactly the shapes the locks hold refuses
  everything else by construction, smaller than the dependency.
- **Two defects found**, each owed to the PR it lands in: the engines' `node` was whatever
  `node` the PATH finds (none from Finder; fixed by `untangle/device-node`, #6006), and Codex's
  device-code sign-in needs a ChatGPT setting (`untangle/device-signin`). A helped runner,
  started by a root daemon, runs in the root security session, so it cannot use the user's
  login keychain, and needs none: Claude Code's keychain write is refused there and lands in
  `.credentials.json` under its `CLAUDE_CONFIG_DIR`, as its docs say, on macOS 15 and 26
  (the `keychain-probe` job, `device-install-helper-signin.md`). In the user's own session
  with `HOME` the engine home (the keychain device's runner), `security` had no default
  keychain and its add hung, and Claude Code's write landed nowhere, until every engine home
  was given keychain preferences naming the System keychain its default and search list, so
  the write lands in the same file there too (`device-signin-macos-store.md`).

## The design, as built

- **One install, in the runner's core** (`sandbox/runner/core/install.ts` `installEngine`),
  since `engineBin`'s layout is the core's and every place installs by the same record:
  1. the record's lock, bundled into the runner (`sources/src/locks.ts`, written by
     `npm run generate`), refused unless its SHA-256 is the record's `lock_sha256`, and unless
     each package with an install script is accounted for (`scriptProblems`);
  2. each package this system takes: an optional one whose `os` or `cpu` excludes it is
     skipped, and so is a platform package the record's `placed` does not name for it (the
     musl twins); a system `placed` names no build for is refused;
  3. each fetched only from the record's `hosts.registry` over https, no redirect, within
     `FETCH_MS` and `FETCH_MAX_BYTES`, checked by SHA-512 against the lock's `integrity`
     before a byte is unpacked; then unpacked as regular files and folders alone under its
     own path, the top folder stripped, within `UNPACKED_MAX_BYTES`, each pax header taken
     only as it restates the next entry (below). Any other entry type, an absolute name or one
     with an empty or `..` part, fails the install loudly (Fact 8);
  4. the record's `placed` file linked over its stub (copied across devices), and
     `node_modules/.bin/<bin>` linked as `npm ci` links it, so `engineBin` and the protected
     install's proof are unchanged;
  5. its `verify_argv` run in a home of its own, its output naming the record's version;
  6. the marker `<id>/.installed` written last, then the whole folder renamed over
     `<engines>/<id>`.
- **All of it in `<engines>/.<id>.next`**, renamed into place only once whole, the last
  install moved aside first; a failed or cut-short install leaves the last one whole, and
  one cut short between the two renames leaves it at `.<id>.old`, which the next install
  puts back before anything else.
- **Installed by marker** (`installedAt`): the marker holds the record's whole `cli.install`,
  so a pin bump, or any change to the install, reads as not installed. The runner's report
  (`signins.ts` `installed`), its sign-in reads and a run's refusal (`run.ts`
  `engine_not_installed`) all read it, and the window shows the engine as "Another version is
  installed here" with Update.
- **Record data** (Direction 2): `cli.install.placed` (`from` with `{system}`, `to`, the
  `systems` it is built for, `why`, `cite`, `read`) on Claude Code; `cli.install.inert_scripts`
  (each package, its `version`, `why`, `cite` at that version, `read`) on Gemini and pi, so a
  pin bump that moves a scripted package fails until its script is read again.
  `sources/src/lock.ts` holds the one reading of a lock, which the record check, the guard and
  the install share.
- **The runner and the window:** the runner's `engines()` gives each npm record's row
  (installed, outdated, missing, installing with its packages done, or failed with why); its
  `install` message installs one, refused while a live run of that engine runs here, and the
  installs are read again at its end so a change reattaches and the next report names it. The
  app's host keeps the rows the runner sends and tells the window; the window's **Engines**
  section shows each with Install or Update, and the preload's `installEngine` asks for it by
  id.
- **The protected install writes the same marker**, by the same core install
  (`desktop/install/install.ts`), so `installed()` by marker counts its engines; since
  `untangle/engine-install-one` it is the core's `installEngine`, its CLI checked as the
  registered user (`engine-install-one.md`).

## The tarballs' shapes

The research read five tarballs (Gemini's, pi's own, one node-pty native, Claude Code's and
Codex's) and found ustar regular files alone, so the reader took type `0` alone. The package
check's first run refused pi on both Macs (run 48367330058): two of pi's 123 packages are not
that shape. Every non-platform tarball of the four locks was then read header by header,
nothing unpacked or run:

- `@types/node` holds 17 folder entries (type `5`), its top folder `node/`, not `package/`;
- `buffer-equal-constant-time` holds 7 pax extended headers (type `x`), one before each file,
  each restating that file's `path` and `size`, exactly its ustar header's, beside node-tar's
  `NODETAR.*` and the `SCHILY.*`, `uid` and `gid` records;
- `agent-base` and `https-proxy-agent` (Gaxios's copies) each pack `dist/index.js` twice,
  first as `package/./dist/index.js`, with the same size: the second run of the package check
  refused that `.` part (run 48374978346);
- every other one is regular files under one top folder (which the reader strips whatever its
  name, as npm does), with no empty, `.` or `..` part.

So the reader takes these two shapes, and nothing more (the coordinator's call):

- **A folder entry is a folder**, made under the package's folder, by the same name checks as
  a file's (the top folder alone names the package's folder itself), and holding no bytes;
- **A `.` part names the folder it is in**, so it is dropped, and an entry written twice is
  the later one, as npm's tar leaves it; an empty or `..` part is still refused;
- **A pax header is skipped** only when its `path` and `size` records, where it has them,
  equal the next entry's own header's: it can neither rename nor resize the entry it stands
  before, so its other records change nothing npm's layout keeps, and are ignored. A
  mismatch, a pax header after another, one that ends the archive, or records that are not
  whole refuse the install;
- global pax headers (`g`), GNU long names and links (`L`, `K`), links and devices are
  refused as before: a pin bump whose lock packs one fails CI's install, not a user's.

## What the build settled past the research

- **Verify before the rename**, not after it: a CLI that does not run (Claude Code's stub,
  for one) never replaces a whole install.
- **The marker holds the whole `cli.install`**, not only its `integrity` and `lock_sha256`: a
  changed `placed` or bin is another install too.
- **The window's end-to-end test** shows the page on views the test sets
  (`desktop/test/window.e2e.mjs`), the Install ask recorded by its fixture, not a stand-in
  engine through the app: the app shows only its real records, so a stand-in engine there
  would need a door into the app for the test alone. The runner's half is
  `desktop/runner/device.test.ts`, the core's `sandbox/runner/core/install.test.ts` against a
  loopback registry, and the core's install from the real registry the package check's
  step 8 on both Macs.
- **`desktop/app/main.ts`** gains the one argument that hands the window the runner's host,
  though the file is `untangle/device-node`'s; this branch merged `main` after #6006.
- **The package check's step 8** was #6006's engines on the app's Node, installed by npm with
  scripts off; it now installs them by the core (`desktop/test/engines.mjs --packaged`), on the
  PATH the app's host gives its runner (`runnerPath`), so each engine that starts by
  `#!/usr/bin/env node` is proved on the app's Node, and Claude Code's native CLI with it.
  It runs the core in the job's own Node with its `fetch`, not in the runner's utility
  process on Electron's `net.fetch`: that path is proved by the founder's first device run
  (owed below).

## The runner by digest

- **Closed for the protected install** (#5902, #5903): its `helped-runner.mjs` is a file of
  the attested GitHub release, verified against `release.json` under the release's Sigstore
  policy, root-owned, proved against `manifest.json` at each start, and forked by root from a
  path only root writes. Its later updates are `untangle/device-release-updates`.
- **A technical ceiling for the keychain runner** (Fact 15), lifted only with the signed path
  (`untangle/desktop-release-signed`): macOS gives an unsandboxed app no folder its own user
  cannot write without an administrator's prompt; the App Sandbox would sandbox the runner,
  which must run the user's CLIs over their folders (`desktop-app.md` §1); and a loader in
  `app.asar` that evaluates checked bytes would close the check-to-fork swap but not the
  rewrite of `app.asar` and its `Info.plist` hash together, which an ad-hoc signature does not
  stop. That mode holds no rule, so nothing a same-user writer could skip was held
  (`desktop-release.md`, "The runner's bundle").
- `desktop-release.md`'s owed `runAsNode`/runner-by-digest item is closed as re-scoped, struck
  through (#6008's form): its keychain half is the ceiling above, and the rest is owed anew
  there to `untangle/desktop-release-signed`.

## The founder's steps (keychain mode, after this PR and `untangle/device-signin`)

1. Install the app as `desktop-release.md` says ("The founder's install"); its one Terminal
   line stays until `untangle/desktop-release-signed` (corrected: built; from the first
   Developer ID release a browser download installs it, `desktop-release-signed.md`).
2. Open TinyAssets, sign in in the browser, choose **Pair**, and approve in the TinyAssets web
   app.
3. In the window's **Engines**, choose **Install** beside Claude Code, and wait for
   "Installed".
4. Choose **Sign in** beside Claude Code. The browser opens claude.com: sign in and approve.
   If the page shows a code, paste it into the box in the TinyAssets window. The row says
   "Signed in" (`device-signin.md`).
5. The same for Codex: **Install**, **Sign in**, and approve in the browser.
6. Go on with 7b in the web app: the computer shows online with Claude Code signed in; start
   the run.

No Terminal step for engines or sign-in remains.

## How it was proved

- `sandbox/runner/core/install.test.ts` (`npm run test:root -w sandbox`), against a loopback
  registry serving tarballs the test builds, its fetch the install's own with the registry's
  origin swapped: this system's packages alone installed, the other system's and the dev ones
  never asked for, the bin linked, the marker written; `placed` applied, the musl twin and the
  other native never fetched; a system `placed` names no build for refused; an unaccounted
  script and a lock that is not the record's refused before any fetch; a package whose bytes
  are not the lock's installs nothing and the last install stays whole; another install of the
  record not counted; folders installed, a file whose pax header restates its path and size,
  and a name with a `.` part as the later of its two entries; a tarball holding a link, hard
  link, device, global pax header, GNU long name or link, `../`, an absolute name or no folder
  refused, and so are a folder out of its folder, absolute or holding bytes, and a pax header
  naming another path or size than its file's, with no entry after it, after another, or of
  records not whole; a fetch past its size or deadline refused, the install cut short leaving
  no engine installed, and a fresh install then whole.
- `desktop/runner/device.test.ts`: each npm record's row, missing, installed, and another
  version's install shown outdated and reported not installed; an install that fails says why,
  asking no host but the record's registry; no install over a live run of the engine. The fake
  CLIs the file installs now carry the marker, as every install writes it.
- `sources/guards/sources.test.ts`: the lock the runner reads is the record's by the same
  digest it checks, and every package with an install script is the one `placed` stands in
  for or is in `inert_scripts` at the lock's version of it.
- `desktop/test/window.e2e.mjs` (Linux CI): the Engines section's text for each state, no
  button while installing or once installed, and Install and Update asking for that engine.
- The package check (`platform-desktop-package.yml` step 8, `desktop/test/engines.mjs`), on
  `macos-15` and `macos-15-intel`: all four engines installed by the core from the real
  registry, each `verify_argv` naming its version on the app's Node.
- Each mutation was run once against its test and failed it (the PR's body holds the table).

## Owed

- [x] ~~Each engine's vendor sign-in from the window (`onTerminal` by system, the runner's
  `login`, `code`, `cancel-login` and `logout`, the paste box), and Codex's device-code
  sign-in as record data (`login.device`): `untangle/device-signin` (B).~~ Done in
  `untangle/device-signin` (`device-signin.md`): Sign in and Sign out on Claude Code's and
  Codex's rows, the page opened on the owner's click after `signinShape`, the paste box, the
  runner's four asks, `onTerminal` by the system table's `terminal`. Codex's device sign-in
  is its browser login, pinned as `login.device`, since its device code needs a ChatGPT
  setting.
- [x] The app's own pinned Node at `Contents/Helpers/node`, `runAsNode` off, `layout.node`
  from the host, and the runner's PATH, so Codex, Gemini and pi run from an app opened in
  Finder: `untangle/device-node` (C). Done in #6006 (`device-node.md`).
- [x] The capacity setting kept in the app, sent at each runner open, and the helper's op:
  `untangle/device-capacity` (D). Done in `untangle/device-capacity` (`device-capacity.md`):
  "Runs at once", off by default, held to one range (`runsAtOnce`) at the window, the app and
  the helper's `capacity` op, kept in `capacity.bin`, sent at each `open` and each change.
- [x] A helped runner's vendor sign-in, after a probe that a root daemon's child reaches the
  user's login keychain: `untangle/device-install-helper-signin`. Done there
  (`device-install-helper-signin.md`): the helper relays the four asks to the asking user's
  own runner, and the `keychain-probe` job shows that child's Claude Code keeps its sign-in in
  `.credentials.json` under its engine home, never a keychain.
- [x] One script-free install for every place: the protected install and the sandbox's
  template on `installEngine`, deleting the build account, `asBuildAccount`,
  `sweepBuildAccount`, `certificatesOf` and the macOS `dscl` account:
  `untangle/engine-install-one`. Done there (`engine-install-one.md`); its template pin is
  owed there.
- [ ] The founder's first device run installs Claude Code from the window, on the
  `desktop-v<N>` app: `live:` the founder's first device run.

## Sources (read 2026-12-09)

- The four locks, and each tarball's metadata on registry.npmjs.org.
- `@anthropic-ai/claude-code` 2.1.309 `install.cjs`
  (https://unpkg.com/@anthropic-ai/claude-code@2.1.309/install.cjs).
- `@github/keytar` 7.10.6, `node-pty` 1.0.0, `@google/genai` 2.32.0 and `protobufjs` 7.6.6
  `package.json` and scripts, on unpkg.com.
- The research: `device-install.research.md`, §2 (the install), §5 (the runner by digest), §7
  (the split) and §8 (the tests).
