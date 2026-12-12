# untangle/device-signin as built (2026-12-09)

`untangle/device-signin`, PR B of `device-install.md`'s split: each engine's vendor sign-in on
this computer, from the app's window, and Codex's device sign-in as record data. Its design is
the research's §3, and its tests §8 B (`device-install.research.md`, read from `main` at
`d5f94d184`, #6007). The carried nits from #6007's and #6008's reviews land here too.

## The design, as built

- **Which engines sign in here**: a record whose sign-in a device may make
  (`login.use.device.verdict` `allowed`, `signsInHere`): Claude Code and Codex. Gemini's is
  forbidden on a device by Google's terms, and pi has no login, so their rows show no sign-in
  (`signed_in: null`).
- **The runner's half** (`desktop/runner/signin.ts`): `signIn` runs the record's login at a
  device (`loginAt(login, "device")`) in the engine's one home here (`engineHome`), on a
  terminal of its own by the system's `script` (`onTerminal`). Each prompt it prints is read
  by the core's `plain` and `prompted`, held to the record's device page (`signinShape`)
  before it is told, and one off that shape ends it `refused` with its fixed reason. Its end
  is the CLI's exit (then `signed_in` only if the record's status check says so), its
  deadline (`expires`), or the owner's cancel. A pasted code goes to the CLI's stdin alone,
  one bounded line (`pastedLine`, shared with the sandbox's runner). `signOut` runs the
  record's `logout_argv` in the same home, then the status check.
- **`DeviceRunner`**: `login`, `code`, `cancelLogin` and `logout`, one sign-in at a time, and
  only of an engine installed here whose sign-in a device may make. After a sign-in or a
  sign-out ends, `signinsChanged()` reads the sign-ins again, so a change reattaches and the
  next report names it. Each engine row carries `signed_in`. `halt` cancels a sign-in going.
- **The messages** (`desktop/runner/main.ts`): down, `login`, `code`, `cancel-login` and
  `logout` beside `install`; up, `signin`, whose states are `SIGNIN_STATES` alone, its URL and
  code the record's own, a refusal's reason one of `SIGNIN_REFUSALS`.
- **The host and the window**: the host posts the owner's asks (`RunnerHost.ask`) and keeps the
  last `signin` report. The page shows **Sign in** or **Sign out** on Claude Code's and Codex's
  rows; while a sign-in waits, **Open the sign-in page**, the paste box (while the record
  `accepts_code`) and **Cancel the sign-in**. The page opens only on the owner's click, by
  `shell.openExternal(host.signinPage())`, which holds the URL again to the record's device
  page and to a sign-in still waiting (`open` or `code_sent`). The security guard allows that
  handoff alone (`desktop/guards/security.test.ts`).
- **`onTerminal` by system**: the core's `login.ts` holds each `script`'s form (util-linux's
  `script -qfec "<cmd>" /dev/null`; BSD's `/bin/sh -c '/bin/cat | { /usr/bin/script -q
  /dev/null "$@"; ...}' sh <argv...>`, below), and each system in `desktop/install/system.ts`
  names its own (`terminal`: Linux `util-linux`, macOS `bsd`). The sandbox's is a constant
  beside its layout (`sandbox/runner/sandbox.ts` `TERMINAL`). No native pty module. Each
  sign-in runs in a process group of its own (`spawnBounded`), and a cancel signals the
  group.
- **Codex's `login.device`** (§3.4): its device code needs a ChatGPT setting, so a device runs
  its browser login instead: the same argv without `--device-auth`, the CLI opening the
  browser and its loopback finishing the sign-in. Its page is pinned as data:
  `auth.openai.com/oauth/authorize`, each fixed parameter as codex-rs 0.166.0's
  `build_authorize_url` sends it, `code_challenge` and `state` free. The schema's
  `LoginPrompt` is the part a place may hold of its own (`argv`, `url_pattern`, `url`,
  `code_pattern`, `accepts_code`, `expires`), checked alike at both places
  (`sources/src/check.ts`), and `loginAt` reads a place's.
- **Carried nits**: `owed_problems`' message names the struck form, `- [x] ~~<its text>~~
  <what was done>`, with a space after the strike (review 6268002218 on #6008); an install an
  update cut short left at `.<id>.old` is put back as the runner opens, before any run, by the
  core's one `putBack` that `installEngine` also calls (review 6268967384 on #6007).

## What the build settled past the research

- **macOS's `script` takes its stdin over a pipe** (found in CI, closing the research's §3.6
  "behaviour with a piped stdin unprobed"). At `318fd3990` both Macs' step 8 failed: each
  login ended at once, before its CLI started, and the step's check of `script` around
  `/bin/echo` printed `script: tcgetattr/ioctl: Operation not supported on socket`, exit 1
  (run 48416455960, then the run at `077083f97`). macOS's `script` accepts only `ENOTTY` from
  a stdin that is not a terminal, and a Node child's piped stdin on macOS is a socketpair,
  which answers `EOPNOTSUPP`. The main session chose the pipe route, keeping BSD `script` as
  the pty: `/bin/sh` puts a real `pipe(2)` between `/bin/cat`, which reads the runner's
  stdin, and `script`, then ends that `cat` once `script` ends (`pkill -PIPE -P $$ -x cat`,
  since a pipeline waits for both) and exits as `script` did. A pasted code still goes only
  over the child's stdin; nothing is in an argv, the environment or a file.
- **The package check ends a quit app's whole group before removing its home** (found in
  CI, darwin-arm64 job 148727811285): step 5 SIGKILLs the app, whose helpers outlived it for
  a moment, writing in its home, so the home's removal failed `ENOTEMPTY`. The app now leads
  a process group of its own in `desktop/test/packaged.mjs`, ended and seen gone first.
- **The sources the app's main reads name their files whole** (found in CI, the Linux app
  check, job 148730862311): the app's main runs from the tree unbundled in `app.e2e.mjs` and
  in a run from the tree, and now reads `sources/src/signin.ts` and `served.ts` to check a
  sign-in's page. Their imports, and those they reach, named no `.ts`, and the records' JSON
  no import attribute, which only a bundler forgives: Node's own loader refused the main
  (`ERR_MODULE_NOT_FOUND`), so no window opened. They are spelled whole now, the records'
  by their generator (`sources/write-records.ts`). `app.e2e.mjs` ends an app that opens no
  window, its whole group, and fails with what it said, so a failed hook never hangs the job.
- **A throw in a sign-in is a `failed` report** (reviews 6271559306, 6271642744): its home
  refused as it starts or at the status check, or its terminal never started, ends it
  `failed` after its `starting`, said with the error's message alone; a sign-out's alike, and
  the runner's entry catches what `login` or `logout` still throws, so no rejection is left
  unhandled in the runner's process.
- **A pinned parameter may list two to four values.** Codex's login server falls back from
  port 1455 to 1457 (`server.rs`, `FALLBACK_PORT`, kept "in sync with the Codex CLI Hydra
  redirect URI allow-list"), so its `redirect_uri` is one of two. A list is distinct values
  only, each as bounded as a single value.
- **The credential check reads the unpinned parameters alone.** Codex's page pins
  `id_token_add_organizations=true`, whose name matches the credential pattern's `token`; a
  pinned value is the record's own, so only the rest could carry a credential.
- **The terminal is not on the core's layout.** The hook program bundles
  `desktop/runner/layout.ts`, so the system's table is read where a sign-in runs
  (`signin.ts`), not by the layout.
- **No device sign-in completes on its state alone** (`complete_on_state`, the sandbox's
  Gemini path): a guard holds that no record a device may sign in has it
  (`sources/guards/sources.test.ts`).
- **A device's prompt is held to its record's shape alone**, without the sandbox's second
  check against its home's secret files (`credentialShaped`): the sandbox's prompt leaves the
  VM for the owner's object, while a device's goes only to the owner's own window here.
- **A sign-out stops no run itself**: a ruled run whose sign-in changes under it is stopped by
  its fence, as before (`fence.ts`).
- **The runner's fake CLI is the test's own.** The research named `sources/test/claude-fake.mjs`
  as a fake of the CLI; it is a fake Messages API for the real CLI, so `device.test.ts`
  writes its fake CLI as its other tests do.
- **The macOS probe is part of step 8**, not a step of its own: it needs the engines step 8
  installs.

## How it was proved

- `desktop/runner/device.test.ts` (on Linux, util-linux `script`), against a fake Claude Code
  CLI: a login shows the record's page, takes a pasted code to its stdin, ends `signed_in`,
  reattaches, and the next report says so, with the code in no report; a logout reattaches
  and reads signed out; a page off the record's host, or one carrying a token's shape, ends it
  `refused` with the page never told; a code with a line break, past `SIGNIN_PASTE_MAX` or
  empty is never sent; cancel ends it `cancelled`, its CLI and the CLI's parent gone with it,
  and its deadline `expired`; one sign-in at a
  time, none of an engine not installed or forbidden on a device; an install left at
  `.pi.old` reads installed after `open`.
- `desktop/runner/host.test.ts`: the owner's asks go to the runner; the page is opened only
  while a sign-in waits, and only its record's own.
- `sources/guards/sources.test.ts`: Codex's device page on its login hosts; a URL built as
  codex-rs 0.166.0 builds it passes at a device on either port and is refused at the sandbox,
  and the sandbox's page is refused at a device; no device-allowed record completes on state;
  a bad `device` and bad parameter lists refused.
- `desktop/test/window.e2e.mjs` (Linux CI): Sign in and Sign out asks, pi with no button; a
  waiting sign-in's page, paste and cancel, Codex's Sign in hidden meanwhile; a refused
  sign-in's words with Sign in offered again.
- The package check (`platform-desktop-package.yml` step 8, `desktop/test/engines.mjs`), on
  `macos-15` and `macos-15-intel`: the real `claude auth login` and `codex login`, run by
  `signIn` under the BSD `script` in a fresh engine home, each show a page of the record's
  device shape within 90 s and are cancelled; each ends within 30 s of its cancel, and no
  process of it (the CLI, `script`, the shell and its `cat`) is left running. A login that
  shows no page has the step print what `script` itself says around `/bin/echo`. No sign-in
  is made.
- Each mutation was run once against its test and failed it (the PR's body holds the table).

## Owed

- [ ] The founder signs Claude Code, then Codex, in from the window on the `desktop-v<N>`
  app, and the owner app's Your computers row shows each signed in; recorded: each prompt
  macOS showed, and `auth status` in the engine home (status only): `live:` the founder's
  first device sign-in.

A helped runner's sign-in is `untangle/device-install-helper-signin`. Its probe found that
this PR's macOS keychain device could not keep Claude Code's sign-in: in the user's session
with `HOME` the engine home, `security` hung and Claude Code's write landed nowhere, so its
sign-in read not signed in at the status check. `untangle/device-signin-macos-store` gives
every engine home keychain preferences naming the System keychain its default and search
list, so Claude Code keeps its sign-in in the engine home's `.credentials.json` there too
(`device-runner.md` §2, `device-signin-macos-store.md`): the live step above is expected to
pass for Claude Code on a keychain Mac, and records any dialog macOS shows a person there.

## Sources (read 2026-12-09)

- openai/codex `rust-v0.166.0`: `codex-rs/login/src/server.rs` (`run_login_server`,
  `build_authorize_url`, `DEFAULT_PORT`, `FALLBACK_PORT`), `login/src/oauth/authorization.rs`
  (`build_authorization_url`), `cli/src/login.rs`, `login/src/auth/default_client.rs`
  (`DEFAULT_ORIGINATOR`).
- `script(1)`: util-linux 2.39; the BSD manual's synopsis, `script [-q] [file [command ...]]`.
- The research: `device-install.research.md`, §3 (the sign-in), §8 B (the tests) and §9 (the
  founder's steps).
