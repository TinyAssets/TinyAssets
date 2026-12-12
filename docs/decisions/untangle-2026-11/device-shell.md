# device-shell as built (2026-11-29)

`untangle/device-shell` is the device's own half of PL5. `device-egress.md` (#5887) owes it in
§7, `device-run.md` (#5885) owes it as the answers to the link's commands, and
`device-runner.md` owes it five lines. The research came first (Fact 14) and is recorded here
whole. It shows the half is four PRs in sequence, by what each part needs, so this PR builds
the first: the runner that makes a paired computer a place and runs a run there. The other
three are designed here and owed below, each with its branch.

## Research (Fact 14), every source read 2026-11-29, code at #5887's head (9b7fd77ba)

### 1. What the device's half must do, from the owed lines

From `device-egress.md` §7, `device-run.md` §2 and `device-runner.md` §2, §3, §5 and §6:

- answer `signin-check` once with the report (the check's epoch, the capacity, each signing
  engine's sign-in, status only, and the live runs with their lease epochs), over HTTPS;
- run a `launch` as the user, in the workspace folder, on the record's own unattended flags and
  permissions; stop at `cancel`;
- add `x-ta-device` to every call its CLIs make to the egress host, on loopback;
- post events and sync by the device's key and the run's own secret (`x-ta-run`), never a
  sandbox's credential;
- keep the outbox while away, and never end a job by a failed post while the link is down;
- reattach (a fresh link, so a fresh check) when the runner restarts and when its capacity or
  an engine's sign-in changes;
- lay out its folders under the user's data folder, named under its real path taken once;
- keep one home per vendor-signed-in engine and a run's own home for a key-only engine;
- place each record's hook and decide files by place, with the device's hook program;
- resume pi from another place by `--fork`, stage sessions out by session id, fetch the
  runner's bytes by digest, install each engine by its record's integrity;
- run in the desktop app's utility process, and say in the app that the rule files are
  editable on this computer.

### 2. What the core already gives a place's shell, and what it lacked

The core (`sandbox/runner/core`, `runner-core.md`) is composed by a shell that hands it a
`Layout`. What the device reuses as it is:

- `invocation` (the argv, environment, files and folder a run's CLI takes from its record);
- `Outbox` and `Poster` (frames within the object's bounds, and the heartbeat);
- `SyncClient`, `syncIn`, `syncOut`, `openMirror` and `project` (the owner's files, the
  skills' projection);
- `makeHome`, `keepHome` and `dropHome` (a key run's own home from the engine's store);
- `spawnBounded` (a CLI in its own process group, stopped by SIGTERM then SIGKILL);
- `hookTools` (the decide door's check of which tools the owner's rules name);
- `engineEnv` and `statesHold` (an engine's status check).

What it lacked, each a hidden link to the sandbox:

- `Poster` put `x-ta-runner` on its posts and `SyncClient` put `x-ta-sync` on its calls: the
  core named the sandbox's credentials. A device's are its key and the run's secret.
- `Poster` always lapsed after `LEASE_TTL_S` with no post taken. A device's run is `away` at
  the object while its link is down, however long (ADR-040 decision 7), so a device's job must
  not end then.
- `reportSync`, which turns a sync's report into the run's events, lived in the sandbox's
  shell, though every place's sync reports the same way.
- An engine's install path (`node_modules/.bin/<bin>` under `<root>/<id>`) lived in the
  sandbox's `binPath`, though the device installs by the same record the same way.

### 3. The desktop app's utility process [E1][E2]

`utilityProcess.fork(modulePath, args, options)` starts "a child process with Node.js and
Message ports enabled"; its options take `env`, `stdio` and `serviceName`. The parent sends by
`child.postMessage`, and the child hears on `process.parentPort`; the child's end is its `exit`
event, and `kill()` stops it. `net` is listed for the main and utility processes, so the
runner's calls in its utility process go by Chromium's network: the owner's system proxy, PAC
and certificate store apply, as for every other call of the app (`link.ts`). So the key is
handed by message, and is in no environment or argument of the runner's process, nor of any
process it starts.

The core's modules import each other without file extensions (the sandbox ships them
bundled), which Node's type stripping does not resolve. So the device's runner is one bundle,
as the sandbox's is (`sandbox/build/bundle.mjs`): a dev run builds it from this tree
(`npm run build:runner -w desktop`), and a release fetches it by digest (owed, §8).

### 4. The data folder by system

- macOS: `~/Library/Application Support/TinyAssets` (Apple's place for an app's own files).
- Linux: `$XDG_DATA_HOME/tinyassets`, or `~/.local/share/tinyassets` when it is unset, empty
  or not absolute (the XDG Base Directory spec).
- Windows: `untangle/device-windows` (`device-runner.md` §7). A Windows computer is refused
  loudly at the runner's start, so no run starts on a layout its hooks cannot hold.

Under it are `workspace` (the owner's files, as synced in), `state` (the engines' stores),
`homes`, `runs` (each run's own `{system}` folder), `sync` (the mirror, the projection) and
`engines` (each CLI, `engineBin`). The root's real path is taken once (`realpathSync.native`),
so the core's `safeDirs("/", …)` finds no link on any path it makes (`device-runner.md` §5).

### 5. Homes, and the one ceiling they make

- **A vendor sign-in keeps one home, the engine's own** (`homes/engine-<id>`): Claude Code
  keeps its `.credentials.json` under its config folder, never a Keychain entry while `HOME`
  is the engine home, and Codex its file under `CODEX_HOME` (`device-runner.md` §2), so the
  user's sign-in is there for every run. On macOS every home a device makes, the engine's
  and each key run's, has keychain preferences of its own naming the System keychain its
  default and search list (`homeKeychain`), so a CLI's keychain write there is refused at once
  and Claude Code's lands in that file, in the user's own session as in the helper's
  (`device-signin-macos-store.md`). Nothing of TinyAssets touches a keychain item with `HOME`
  a home there; the device writes only that home's keychain preferences.
- **A key run has its own home**, made fresh from the engine's store and kept back into it at
  its end (the core's `makeHome` and `keepHome`), so a key run reads no vendor sign-in and its
  sessions stay for the next run of that conversation here.
- **The ceiling.** Claude Code's record writes per-run files into the home: its MCP file
  (`{home}/run/mcp.json`, carrying the run's own MCP door) and its settings. In a shared home,
  two runs at once would overwrite each other's. So a vendor-signed-in engine's runs at a
  device go one at a time (`Serial`, keyed by the engine's home). They wait; they are never
  refused. This is a recorded technical ceiling (Fact 15). `untangle/device-hooks` lifts it by
  moving those files under each run's own `{system}` folder, by place.

### 6. The forwarder

A run's CLI holds only its run's own URLs and secret, as in the sandbox. The device's runner
moves each egress-host URL its start carries (its MCP doors, each config variable set to one,
each of its own MCP servers reached through the egress door) to a loopback forwarder
(`relocated`). The forwarder sends each call on to the egress host with the key added.

- It forwards only a run's own doors (its MCP door, its model calls, decide by the run its
  credential names) of a run live here. Any other path is `404`. So it is no way to the egress
  host's other doors (events, sync, the report, sign-in), nor to any other host.
- It refuses any call with an `Origin` (`403`). A CLI sends none, and a web page the user opens
  could otherwise reach the loopback.
- It holds a body to `EGRESS_BODY_MAX`, the egress door's own bound (`413` past it), and
  streams the answer back as it comes (a model's server-sent events).
- It overwrites any `x-ta-device` a caller set, and strips the hop's own headers.

The runner's own calls (its posts, its sync, its report) go by the same network with the key
put on directly (`Send`), never through the forwarder.

### 7. The report and the reattach

`device-run.md` §2: each check is answered once, and a second report of it is refused
(`REPORT_STALE`). So the report is sent again only on a network failure, a `5xx` or a `429`
(its wait doubling to a heartbeat), and only while that check is the latest. Any refusal ends
that check.

A fresh check needs a fresh link (`Link.reattach`). The runner asks for one at its start (a
fresh runner holds no run of the old one's, so the object settles them by its report), when
the owner's capacity is set, and when an engine's sign-in here differs from what it last
reported. It reads the sign-ins again at each run's end (a CLI may have refreshed or lost its
sign-in) and when the host says a sign-in happened. A sign-out made outside the app shows at
the next attach, whose check reads every status afresh. No timer polls the CLIs.

The capacity is the owner's own setting here, off by default (Fact 15), so it is
`RUNS_CEILING`, the platform's own ceiling, until the owner sets one. It is "Runs at once" in
the window's paired section, kept in the app's `userData` (`capacity.bin`, the keychain's
sealed file), handed to the runner at each `open` and each change, and to the protected
install's helper by its `capacity` op (`untangle/device-capacity`, `device-capacity.md`).

### 8. Safety, as the lane asks it

- **The device key lives in the OS keychain** (`pairing.ts`, #5882). It is handed to the
  runner by message alone (`runner-host.ts`), and is in the runner's memory only. No CLI's
  environment, argument or file holds it: each CLI's environment is its record's allow-list
  (`invocation`), and the test asserts the key is in none of what the CLI sees.
- **A run's secret reaches only its own run**, as far as TinyAssets hands it out. Each run's
  posts and sync carry its own secret. Its CLI's environment and files hold only its own URLs.
  But every run here is the same user, so a CLI can read another live run's environment
  (`/proc/<pid>/environ` on Linux, the process list on macOS). That is the device's model
  (`device-runner.md` §3: every run there is the owner's own authority, and nothing is hidden
  from the user). The doors still hold each secret to its own run's grant, and refuse it once
  that run settles. A device that must keep runs from each other needs an OS user per run,
  which no desktop gives without admin rights. This is recorded, not built.
- **What a hook reads at run time.** In the sandbox, a hook's values come from root-owned
  files. On a device no file is out of the agent's reach, since the agent runs as the user.
  So `untangle/device-hooks` must serve each value a hook reads from the runner's own memory
  over a channel of its run's, never from a file. Until then, a run that carries a hook is
  refused at a device (§9), so no rule is skipped there.

### 9. Why four PRs, in sequence

Each later part changes the run sequence this PR builds (`run.ts`), so they are sequential,
never stacked:

1. **This PR, `untangle/device-shell`:** the layout, the homes, the forwarder, the report and
   reattach, launch and cancel, the outbox while away, the run sequence over the core, the
   host in the utility process, and the core's four hidden links (§2) removed.
   - Its report says what it takes (§12): the engines installed here, and that it carries no
     run's hooks yet. So `choose` never places there a run that carries a hook (the agent's
     own, or the owner's rules naming a tool) or one whose engine is not installed; that run
     goes on to the sandbox.
   - Where its state changed after its report placed a run, it refuses the run loudly by a
     code the object repeats (`device_hooks_owed`, `engine_not_installed`, `agent_missing`).
2. **`untangle/device-hooks`:**
   - each record's hook and decide files by place: Claude Code's `{system}/settings.json` by
     `--settings`; Codex by `-c`, probed first on 0.166.0; pi as now;
   - the device's hook program at its layout, reading its values from the runner (§8);
   - a run's own config files under its `{system}` folder where the home is shared, which
     lifts §5's ceiling;
   - the env-file and definition refusals at the device (the sandbox's `envFiles` and
     `definitionHeld`);
   - the app's words that the rule files are editable on this computer.
3. **`untangle/device-sync`:**
   - a run's sessions staged out by its session id (`resume_paths`) where its home is the
     engine's;
   - a cross-place resume's sessions fetched in (the sandbox's `storeResume`);
   - pi's resume from another place by `--fork`, as record data beside `resume_argv`.
   - Until it lands, a conversation's session is handed to whichever place takes its next
     run, and a place that lacks it fails loudly there: nothing kept a conversation at the
     place of its last run. It is built as the four PRs of `device-sync.md`.
4. **`untangle/device-install`**, split by its research (`device-install.md`):
   - each engine installed by its record's integrity under `engines/`, from the app's
     window's Engines, with no npm and no install script: done in `untangle/device-install`;
   - the runner's bytes fetched by digest and checked: closed for the protected install
     (#5902, #5903), whose release is the attested one, not the doors'; for the keychain
     runner a stated ceiling until the signed path (`desktop-release.md`, "The runner's
     bundle");
   - each engine's vendor sign-in on the device, by that CLI's own login in its home, from
     the window: `untangle/device-signin`;
   - the app's own pinned Node, with `runAsNode` off: `untangle/device-node`;
   - the capacity setting: `untangle/device-capacity`; the rest of the Morphy-like window
     is `desktop-app.md`'s (keep-awake, the tray, folder grants);
   - the release's signing (§10): `untangle/desktop-release-signed`.

### 10. Signing

- **A dev run needs no signing.** Electron's own binary runs the app from the tree
  (`npx electron platform/desktop`), and the runner is the bundle `build:runner` writes.
- **A release needs:**
  - on macOS, a Developer ID Application certificate, the hardened runtime, and Apple's
    notarization (`notarytool`), or Gatekeeper refuses the download. The keychain entry is
    then keyed to the signed app;
  - on Windows, an Authenticode certificate (OV or EV, or Azure Trusted Signing), or
    SmartScreen warns at every install;
  - on Linux, none: a signed repository is optional.
- These are spending and outward-facing acts, each the founder's (Fact 4), owed with
  `untangle/desktop-release-signed` (macOS) and `untangle/device-windows`.

### 11. The founder's first real desktop run

It needs all four PRs merged. Then, on a Mac:

1. **Install.** Clone, `npm ci` in `platform/`, `npm run build:runner -w desktop`, then
   `npx electron platform/desktop`, or the release's app as `desktop-release.md` says.
2. **Pair.** In the app, Pair. Approve the code in the owner app. The window shows the link
   online. Then, in the window's **Engines**, choose **Install** beside each engine and wait
   for "Installed" (`device-install.md`). No Terminal step installs an engine.
3. **Sign in.** In the window's **Engines**, choose **Sign in** beside Claude Code (and,
   once installed, Codex). The browser opens the vendor's page: sign in and approve there, and
   if the page shows a code, paste it into the box in the window. The row says "Signed in",
   and the next report names it (`device-signin.md`). No Terminal step signs an engine in.
4. **Watch:**
   - **the keychain:** quit and reopen; the app stays paired and asks nothing;
   - **sleep and wake:** start a long run and close the lid. The run shows `away`. On wake the
     link reattaches, the held frames post in order, and the run goes on or ends;
   - **a network cut:** turn Wi-Fi off mid-run. The CLI's model calls fail, so it ends. Its
     frames post at the reattach and the run settles with its end;
   - **resume across places:** run in the sandbox, then on the Mac, then in the sandbox, in one
     conversation. Each resumes the last (`live:` cross-place resume, `device-runner.md`).

### 12. What a device takes, said before a run is placed (review 6104509028)

The first draft refused at the device a run it could not take (one carrying a hook, one whose
engine was not installed). The object did not repeat those codes, so the owner was told
nothing. And the next run of that conversation was placed straight back on the device, since
the device comes before the sandbox and is warm-first. So a refused run stranded its
conversation.

So the device says what it takes, as data in its report, bounded as the rest of it:

- `installed`: each engine whose record's pinned CLI is installed there, each a served CLI
  record's id, once (at most `ENGINE_SIGNINS`, each at `SOURCE_ID_CHARS`, so
  `DEVICE_REPORT_MAX` grows by `REPORT_ENGINE_BYTES` each, derived);
- `hooks`: whether it carries a run's hooks (false until `untangle/device-hooks`).

The object keeps both on the attach's socket beside its capacity, as `capacity` is kept. Every
place `choose` reads now answers one question, `takes(engine)`: a device's from its report (its
engine installed, and, for a run that carries hooks, hooks carried), the sandbox's always (its
template installs every engine and carries every hook). A run carries hooks when its agent's
`hooks.json` holds any (`carriesHooks`, read with its file) or the owner's rules name a tool
its engine's hook matches (`hookTools`). It is the same rule at every place, so a run a device
cannot take falls through to the next place in the order.

The doors' version before this one hands neither field (`deploy/guards/handed.test.ts`), so
the object takes both optional, failing safe: a report without `installed` is read as the
engines it reports signed in alone (a signed-in CLI is surely installed; no key engine), and one
without `hooks` as none carried. A device reporting through older doors so takes only what it
surely can, never more. They are required once the stage serves no doors version before this
one (owed below).

A device whose state changes after its report (an engine removed, a rule written after the
placement) still refuses at its runner. Its codes are now among `RUN_REFUSALS`, so the object
makes them the run's error and tells the owner once an agent and code, in a computer's words
("the computer could not run it as its report said"), and the app says each
(`doors/app/view.js`). The runner reads its installs again at each run's end, and a change
reattaches, so the next report says it.

## Checked against the Direction and the founder

- **1, 2:** the device runs the user's own unmodified CLI on their own plan, by the record's
  own argv and flags. No engine is named in code: the homes, the status check and the install
  path are record data.
- **3:** no feature editor. The agent's files are the owner's, synced in and out.
- **5:** the core's hidden links to the sandbox are removed here, ahead of the device's use of
  them, not shimmed.
- **8:** with no computer paired, or with its runner not built, nothing changes. A device that
  never reports is never a place.
- **The founder (2026-11-28): vendor cloud first, then the device, then our sandbox:** a
  device's report makes it a place `choose` orders as before. **Subscriptions over keys:** a
  vendor sign-in's home is the engine's own, so the user's plan is what runs. **No code mode
  or "always allow":** the run takes the start's `unattended` and the record's flags, as the
  sandbox's does.

## Decided and built, each fix above what it removes

- **A place's credential is its shell's** (`core/send.ts` `Send`, `sendWith`; `Poster` and
  `SyncClient` take one). The sandbox passes its runner and sync secrets in their headers; the
  device passes its key and the run's secret.
  Corrected by untangle/sandbox-sender-place (`sandbox-sender-place.md`): `sendWith` is the
  sandbox's shell's (`runner/send.ts`); `Send` stays in `core/send.ts`.
  - Removes: `RUNNER_HEADER` and `SYNC_HEADER` named in the core.
- **A device's job never lapses** (`Poster`'s `lapses`). The object's refusal still ends it.
  - Removes: the lapse every place took, which only the sandbox's renewal needs.
- **`reportSync` is the core's** (`core/sync.ts`), from the sandbox's shell.
- **An engine's install path is the core's** (`core/layout.ts` `engineBin`). The sandbox's
  `binPath` is it at `ENGINE_ROOT`.
- **The device's runner** (`desktop/runner/`, its own import layer):
  - `layout.ts`: the data folder by system, its real path once, the homes;
  - `forwarder.ts`: the loopback forwarder and `relocated` (since moved to the runner's core,
    `core/forwarder.ts`, the device's key its headers: `door-forwarder.md`);
  - `signins.ts`: each engine's sign-in here, status only;
  - `run.ts`: a run's sequence over the core;
  - `device.ts`: the frames, the report, the reattach and the capacity;
  - `main.ts`: the utility process's entry.
- **The host** (`desktop/app/runner-host.ts`): the runner forked while paired and started
  again after a capped backoff; the key by message; the link's frames and state down;
  `reattach` up (`Link.reattach`, `Pairing.key`). `desktop/build/runner.mjs` bundles it.
- **The desktop's tests run its runner's tests** (`desktop/vitest.config.ts`'s `runner`
  project), with its budget estimated until CI measures it.
- **The runner's bundle is built and run in CI** (review 6104509028): `test:app` builds it
  (`build:runner`) before the Electron end-to-end test, which then sees the paired app's
  runner, the built bundle in its utility process, answer the attach's check through the real
  doors. The root's `build/` ignore had kept `desktop/build/` out of the first push, so
  `platform/.gitignore` takes it back in.
- **What a device takes** (§12): the report's `installed` and `hooks` (`contract/src/device.ts`,
  `owner/src/reports.ts`), kept on its socket (`devices.ts`), read by every place's
  `takes(engine)` in `choose` (`runs.ts`), the run's hooks from its file and the owner's rules
  (`launch.ts` `ruled`); the device's refusal codes among `RUN_REFUSALS`, with their notice's
  and the app's words.
  - Removes: a device refusing at its runner a run its report could have kept away.
- **A launch's start is read** (`desktop/runner/start.ts`), each field the runner reads held to
  its type and grammar, its authority the owner's, its doors the egress host's.

## Owed

- [x] Each record's hook and decide files by place, the device's hook program reading its
  values from the runner, a run's own config files under its `{system}` folder where the home
  is shared (lifting the one-at-a-time ceiling), the env-file and definition refusals at the
  device, and the app's words that the rule files are editable here (§9.2):
  `untangle/device-hooks`. Done in `device-hooks.md`, but for Codex's
  `-c` hooks (owed there, `untangle/device-codex-hooks`); the hook program's values are kept
  in the CLI's arguments and memory, the rest fenced, rather than read from the runner.
- [x] Sessions staged out by session id where the home is the engine's, a cross-place resume's
  sessions fetched in, and pi's resume from another place by `--fork` (§9.3):
  `untangle/device-sync`. Split in four by `device-sync.md`, its own part done there and the
  rest owed there; what it waits on is the line below.
  - [x] pi's resume from another place by `--fork`, as record data beside `resume_argv`:
    `untangle/device-sync`. Done there (`device-sync.md`): `fork_argv`, chosen by the core's
    `invocation` when the start says the session moved (runner protocol 9), the owner
    knowing where each session was written (`conversations.session_place`); the device
    reads it.
  - [x] Sessions staged out by session id from both of a device's homes, and a cross-place
    resume's sessions fetched in: `untangle/device-sync-3`. Done there (`device-sync-3.md`):
    one core `storeResume` for both shells, one copy of a session per device, Gemini's
    `{sid:N}`, pi's resume by its file.
  - Left, owed in `device-sync.md`: the sandbox's runner forking a moved pi session
    (protocol 9) and the route probe's cross-place turn (`untangle/device-sync-2`).
- [ ] §9.3 across places, live: one conversation that runs in the sandbox, then on the
  founder's computer, then in the sandbox again, each answer recalling the turns before it,
  once `untangle/device-sync-2` and `untangle/device-sync-3` are deployed: `live:` the
  founder's step 7b.
- [x] The runner's bytes by digest, each engine installed by its record's integrity, each
  engine's vendor sign-in on the device, the capacity setting, the Morphy-like window, and the
  release's signing (§9.4, §10):
  `untangle/device-install`. Split by its research in `device-install.md`: the installs done
  there, from the window; the bytes by digest closed for the protected install and a stated
  ceiling for the keychain runner; the sign-in, the app's Node and the capacity owed there
  (`untangle/device-signin`, `untangle/device-node`, `untangle/device-capacity`); the
  release's signing in `desktop-release.md` (`untangle/desktop-release-signed`).
- [ ] The founder's first real desktop run, as §11 says: `live:` the founder's first device
  run.
- [ ] `deviceReport`'s `installed` and `hooks` required, their fail-safe defaults gone, once the
  stage serves no doors version before #5888 (§12): `live:` the first doors deploy past
  #5888.

## How it was proved

- `owner/test/device-run.test.ts` "what a device takes": a run carrying the agent's own hooks,
  one carrying the owner's rules on its tool calls, and a key run whose engine the computer
  has not installed each go to the sandbox while the computer is online, never launched down
  its link; a key run whose engine it has installed goes to it.
- `owner/test/device-egress.test.ts` "a device's refusal of its run": each device code is the
  run's error and the owner's notice in a computer's words.
- `desktop/test/app.e2e.mjs`: the paired app's runner, the built bundle, answers its check.

- `desktop/runner/device.test.ts`, in Node, against a fake of the doors and a fake CLI at the
  record's install path:
  - a check answered once with the report;
  - a launch run in the agent's folder, every call carrying the key and the run's secret and
    none of the sandbox's, the key in nothing the CLI sees, and its doors the forwarder's;
  - posts held while the link is down and sent once it is up;
  - a cancel's end;
  - an engine not installed refused before any sync, and a run carrying a hook refused;
  - a fresh link at a capacity set;
  - the forwarder's refusals, and `relocated` moving only egress-host URLs;
  - the layout by system and under its real path.
- `core/frames.test.ts`: a device's poster never lapses, however long its door is gone, and
  posts what waited once it is back; a post carries its place's credential.
- Mutations, each killed: the forwarder's key, its live check and its `Origin` refusal;
  `relocated`'s config move; the hooks and install refusals; the away hold; the run's secret
  on its calls; cancel; the capacity's reattach; the real path; and the poster's `lapses`.

## Sources

- [E1] Electron, `utilityProcess`: https://www.electronjs.org/docs/latest/api/utility-process
- [E2] Electron, `net` ("Process: Main, Utility"): https://www.electronjs.org/docs/latest/api/net
- XDG Base Directory Specification:
  https://specifications.freedesktop.org/basedir-spec/latest/
- Apple, notarizing macOS software:
  https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution
