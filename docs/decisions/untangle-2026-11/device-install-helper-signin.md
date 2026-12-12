# untangle/device-install-helper-signin as built (2026-12-12)

`untangle/device-install-helper-signin`, owed by `device-install.md`: a helped runner's vendor
sign-in, after a probe of where a root daemon's child keeps Claude Code's. The research came
first (Fact 14), read from `main` at `8d10fc362` (#6027); its sources are below.

## The research, in brief

- **A root daemon's child cannot use the user's login keychain, whatever its uid.** A
  keychain's unlocked state is held per security session, which is the audit session
  (`securityd` `session.cpp`, `kcdatabase.cpp`); the root session's search list is the System
  keychain alone (`StorageManager.cpp` `defaultPreferenceDomain`; TN3137); a launchd daemon runs
  in the global context unless `SessionCreate` (TN2083), and `setuid` does not leave it (Apple
  DTS, forum threads 126148, 685967, 699701). The helper is such a daemon (`helperDaemon`), and
  starts the runner by `spawn` with the user's ids (`Helper.#start`).
- **It needs none.** Claude Code is the one engine here with a keychain store on macOS, and
  its documented fallback writes `.credentials.json` (0600) under `CLAUDE_CONFIG_DIR` when the
  keychain refuses the write ("Credential management", code.claude.com). Codex's record already
  pins the file store, Gemini has no device sign-in and pi no login.
- **The design (b′):** the helped runner signs in exactly as the app's own runner does, in its
  own context, so the CLI's own store is the one its runs read. No session switching, no
  credential handling, no record change. Running it in the user's GUI session (`launchctl
  asuser`, a `gui/<uid>` agent) would cost the helper's pipe guarantee and still not reach the
  keychain while `HOME` is the engine home; the app handing a credential over is ruled out by
  the records' own terms.
- **One open question, the probe's:** what Claude Code 2.1.309 does in the root session
  follows from its code but was not run; and since every engine runs with `HOME` the engine home
  (`engineEnv`), it may write the file in the keychain mode too. The probe settled both, the
  second the other way (below).

## The design, as built

- **The helper's four ops** (`helper.ts`): `login`, `code`, `cancel-login` and `logout`, each
  rebuilt of its own typed fields (`signinAsk`: the engine a record's id, a code text) and sent
  down the pipe of the asking socket's own uid's runner alone, or refused while none runs. No
  ask names whose runner it is, so no user reaches another's.
- **Up the pipe** (`relay.ts`): the runner's `signin` reports and its `engines` rows, kept per
  user and said in `status` (`HelperStatus.engines`, `signin`), none once the runner exits.
- **The runner** (`helped.ts`): hands the four asks to `DeviceRunner.ask`, the one dispatch
  `main.ts` uses too, and says its rows once open.
- **The app** (`app/engines.ts` `EngineHost`): the window's engines, sign-in reports, asks and
  sign-in page come from whichever runs the runner, the app's own host or `HelperStore`, as
  keep awake's runs already do (`main.ts`). `HelperStore` relays each ask by its op and reads
  the rows and the report from the status it already polls every 2 s while paired
  (`HelperLink`), each change told. The page is held to its record by one check
  (`signinPage`), for both.

## What the build settled past the research

- **The helped runner read none of the four asks.** The research named `runner/main.ts`; that
  is the app's own runner. Its dispatch moved into `DeviceRunner.ask`, so both runners take the
  same asks in one place.
- **The rows ride up too.** The window's Sign in sits on each engine's row, and the helper's
  runner sent no rows, so the page showed no Engines section for a protected install.
- **A status read, not a pushed line.** The socket stays one request, one answer; a sign-in's
  state reaches the window within the poll's 2 s.
- **No Install where the helper runs the runner** (`EngineHost.installs`): its engines are the
  protected install's, root's, installed by that install (one install for both is
  `untangle/engine-install-one`, #6032). One asked anyway is relayed like any ask, and the
  helper's refusal of an op it does not know is logged: no case of its own in the store.
- `RunnerHost.ask` is `askRunner`, since `HelperStore.ask` is the socket's request.

## The probe

`desktop/test/keychain-probe-macos.ts`, run as root by `root.mjs keychain-probe-macos.ts` (the
one argument naming its entry), the `keychain-probe` job of `platform-desktop-macos.yml` on
`macos-15`, `macos-15-intel` and `macos-26`, on a manual dispatch and on a pull request
changing the probe, the helper, the runner's sign-in, `engineEnv` or Claude Code's record or
lock. It signs in to nothing, and its only values are random ones made for it, never printed.

Claude Code is installed root-owned from its lock (`installEngine`); its home is the user's own
engine home. A child of the same bundle runs as the user under a launch daemon of the
helper's own shape, started as `Helper.#start` starts a runner (D); started by root in the
job's session (J); by `launchctl asuser` (A); and as a `gui/<uid>` agent where that domain
exists (G). D fails the job unless every `security` call returns within 2000 ms (Claude Code
2.1.309's own bound, past which a write is skipped); Claude Code's write (`claude mcp add
--client-secret`, a random secret) lands in `.credentials.json` (0600) with no keychain item of
its; `claude auth status` answers, signed out, within `COMMAND_MS`; the real `claude auth
login` shows its page and ends at its cancel, nothing of it left; and nothing of the probe is
left; and, right after D and before the probe's own cleanup, the user's login keychain, searched
in the job's session, holds no Claude Code item, where J's raw add and find there with the real
`HOME` show that keychain is searched. J, A and G are recorded. Each context starts from no
`.credentials.json` and no Claude Code item under either `HOME` (D also fails unless it does):
the first run left D's file for the others, so their records could not tell their own write
from none.

### What it found (#6040, head `491cd0cca`, runs 150803327287, 150803327383 and 150803327397; the same on all three Macs, and as on `058674160`)

- **D, the helper's runner** (launchd manager `System`, fd 3 held): the search list and the
  default keychain are the System keychain alone, with either `HOME`; a raw `security add`
  exits 195 within about 70 ms, `find` 44. Claude Code's write lands in `.credentials.json`
  (0600) and finds no keychain item of its; `auth status` answers signed out within a second;
  the login shows its page and ends at its cancel, nothing left. Every check held.
- **J, A and G, the user's own session** (manager `Aqua`; the keychain device's runner is
  here): with `HOME` the user's real home, the login keychain is the default and a raw item's
  add, find and delete exit 0. With `HOME` the engine home, as every engine runs (`engineEnv`),
  there is **no default keychain** (`default-keychain` exits 1), and a raw `security add`
  **hangs** until killed at 60 s. Claude Code's own write then lands **nowhere**: `claude mcp
  add` exits 0 after 2.3 to 4.4 s (past its 2000 ms `security` bound, which it counts as
  transient and skips), with no `.credentials.json` and no keychain item, in the engine's or
  the real login keychain. `auth status` and the login page behave as in D.
- So the helped runner's Claude Code keeps its sign-in in its engine home, as designed; and
  the keychain device's runner, on macOS, keeps none: a sign-in there would read not signed
  in at its status check (Fact 8), never a false success. Nothing of TinyAssets touches a
  keychain item with `HOME` an engine home; since `untangle/device-signin-macos-store` the
  device writes only that home's keychain preferences (`device-signin-macos-store.md`).

## How it was proved

- `runner/helper.test.ts`: the four ops refused while no runner runs, and an ask naming no
  record's engine, or a code that is not text, refused, saying why; `status` says no rows and
  no report while none runs.
- `runner/capacity.test.ts` (the helper's store, on a stand-in helper): each ask relayed of its
  own fields alone, one that does not reach the helper logged; the rows and report read from
  the status, each change told once, none after a forget; the page opened only while waiting,
  as its record pins it.
- `test/root-trials.ts` (Linux, as root): the built runner, asked Sign out of Claude Code at
  the user's socket, runs the CLI's own sign-out in its own context, and the helper's status
  says `signed_out` and Claude Code's row; a stand-in runner gets each of the user's asks as
  rebuilt (a field the client added dropped), none naming no engine, and none of another
  registered user's, asked at their own socket, which is refused; its rows and report go once
  it stops.
- `test/window.e2e.mjs` (Electron, CI): the protected copy's rows offer the same Sign in, and
  no Install or Update.
- The probe, above. Each mutation was run once against its test and failed it (the PR's body
  holds the table).

## Owed

- [x] ~~On a keychain Mac, the app's own runner keeps no Claude Code sign-in: in the user's
  session with `HOME` the engine home, `security` hangs and Claude Code skips its write (the
  probe, above). Research, then fix, where Claude Code's store goes there (an engine home
  `security` can use, or the CLI's file store reached another way), with this job asserting
  J as it asserts D: `untangle/device-signin-macos-store`.~~ Built in
  `untangle/device-signin-macos-store` (`device-signin-macos-store.md`): no documented switch
  forces Claude Code's file store, and `security default-keychain -s` refuses a keychain the
  user does not own, so every engine home a device makes, and each key run's, is given the
  view D has as a file: its own keychain preferences, naming the System keychain its default
  and whole search list (`homeKeychain`, one macOS entry in the system table, the same for
  every engine). Claude Code's write there is refused at once and lands in the engine home's
  `.credentials.json`, in the user's session as in the helper's, so the two modes now share
  one store. This job asserts D, J, A and G alike, and records each under a profile denying
  securityd.
- [ ] The founder signs Claude Code, then Codex, in from the window of a protected install, the
  same rows and buttons as the keychain mode's: `live:` the founder's first protected-install
  sign-in.

## Sources (read 2026-12-12)

- Apple, TN3137 *On Mac keychain APIs and implementations*:
  https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains
- Apple, TN2083 *Daemons and Agents*:
  https://developer.apple.com/library/archive/technotes/tn2083/_index.html
- Apple open source, Security `Security-61439.140.12` and `Security-61901.120.67`:
  `securityd/src/session.cpp`, `securityd/src/kcdatabase.cpp`,
  `OSX/libsecurity_keychain/lib/StorageManager.cpp`, `DLDBListCFPref.cpp`:
  https://github.com/apple-oss-distributions/Security
- `launchctl(1)`: https://keith.github.io/xcode-man-pages/launchctl.1.html
- Apple Developer Forums, Apple staff: threads 126148, 685967, 699701 and 841695
  (https://developer.apple.com/forums/thread/<n>).
- Claude Code: https://code.claude.com/docs/en/authentication (Credential management),
  https://code.claude.com/docs/en/troubleshoot-install; the pinned 2.1.309 darwin-arm64
  binary's embedded JS, read as text, never run.
- openai/codex `rust-v0.166.0`: `codex-rs/config/src/types.rs`,
  `codex-rs/login/src/auth/storage.rs`.
- actions/runner-images: `images/macos/scripts/build/configure-autologin.sh`, `README.md`.
