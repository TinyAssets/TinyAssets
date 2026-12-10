# untangle/desktop-keep-awake as built (2026-12-10)

The owed line of `desktop-app.md`: "Keep awake by the owner's setting (`powerSaveBlocker`), and
the tray, so closing the window leaves a run going". Built from the research (Fact 14,
2026-12-10), read against `main` at `06ae10d66` and #6011's head `96e47894e`, and built on
`main` at `08f19eaa4`, once #6011 ("Runs at once") merged. Its research is summed up below, with
its sources.

## What it answers

Before this PR, closing the one window quit the app (`window-all-closed` → `app.quit()`), and
the quit stopped the runner, whose SIGTERM `halt`s every run's CLI and exits at once, so no
run's end is posted. In the helper's path the app's socket closes, and the helper stops that
user's runner. Either way the run stopped, and the owner's app showed it "asleep … goes on when
your computer wakes" until the app was next opened. Nothing held the computer awake, and there
was no tray.

## The design, as built

- **Close leaves runs going.** While this computer is paired, closing the window hides it; the
  app runs on, linked, its runner with it (`app/lifecycle.ts`). A second launch
  (`second-instance`) and, on macOS, the Dock (`activate`) show it again. Unpaired, the window
  closes and the app quits, as before (`window-all-closed`, `main.ts`). Hiding, not closing, is
  forced: `openWindow` registers its IPC handlers and the page's scheme once, so a closed window
  cannot be opened again.
- **The tray**, one on every system (`Tray`): its tooltip "TinyAssets", a status line ("No run
  going here", "1 run going here", "2 runs going here", with " · asking this computer to stay
  awake" while held; "This computer is not paired"), "Show TinyAssets" and "Quit TinyAssets". Its
  image is the brand mark, made a `Template` image with an `@2x` (`app/tray/`), staged beside
  the app's main by `build/app.mjs`. A desktop may show no tray (vanilla GNOME shows none without an
  extension, and the app cannot know), so the window says, while paired: "Closing this window
  keeps TinyAssets running, so your runs here go on. Open TinyAssets again to come back, or quit
  it below, or from its icon in the menu bar or tray where your desktop shows one.", above a
  quiet "Quit TinyAssets", the app's own quit (`desktop:quit`), so a run going is asked about
  first: with no tray (plain GNOME), it is the one named way out. A tray that cannot be made is
  said in the log, and the app runs on without it (Fact 8).
- **A quit with a run going asks first** (`before-quit`): "A run is going on this computer." /
  "If you quit, TinyAssets stops it here and it does not finish. To let it finish, close the
  window instead: TinyAssets keeps running without it.", with "Keep running" (the default and
  the cancel) and "Quit and stop it". It never asks once the system says it shuts down or logs
  out (`powerMonitor` `shutdown`), with no run going, once a quit has begun, or once the
  window is gone (closed unpaired: no window could be shown again, so no app is left running
  without one), and asks once while its question is open. A quit that goes on lets the window
  close (`quitting`), so Cmd-Q never only hides it.
- **"Keep this computer awake"**, the owner's own setting on this computer, off by default
  (Fact 15). It is kept as "Runs at once" is, by one shared module (`app/setting.ts`, below),
  in `awake.bin`. While it is on and a run is going here, the app holds one
  `powerSaveBlocker` `prevent-app-suspension` (never the display's), however many runs; it lets
  go at the last run's end, at the setting's off, when the runner exits (its count is 0 then),
  and at the quit (`app/awake.ts`). It holds nothing while no run is going. Its words, in "This
  computer": "Keep this computer awake: Off. It may sleep on its own during a run, and the run
  waits until it wakes." ("Keep awake during runs"); "Keep this computer awake: On. While a run
  is going here, TinyAssets asks this computer not to sleep on its own." ("Turn keep awake
  off"); "Asking this computer to stay awake: 1 run is going here." (or "2 runs are"), which
  says what is asked, since a Linux desktop with no session bus holds nothing and says nothing
  (Fact 8); and always "The
  screen can still turn off. Closing a laptop's lid, choosing Sleep, or a low battery still puts
  it to sleep; the run then waits, and goes on when it wakes."
- **The live count**, told up by both runners. `DeviceRunner` takes `live`, a callback told the
  count at each launch and each end (`runner/device.ts`). The app's runner posts
  `{ type: "runs", live }` (`runner/main.ts`); `RunnerHost` keeps it, 0 at its runner's exit or
  end (`live`). The helper's runner sends the same up its pipe (`relay.ts` `Up`, `helped.ts`);
  the helper keeps it per user, 0 when it stops that runner, and says it in its status (`runs`);
  `HelperStore` reads it from its status poll (`live`), and counts 0 once the helper stops
  that runner, at a forget (Unpair, or a removal in the owner's app, which ends the poll) and
  once its socket closes, so no count outlives what reads it; `RunnerHost` counts 0 at an
  unpair too, as it stops its runner. Once the helper's socket closes (the helper stopped,
  restarted or updated), every ask of it waiting and every later one is refused by name
  (`HelperGone`: "the protected copy of TinyAssets on this computer stopped answering the
  app: quit TinyAssets and open it again"), never left waiting: the close is said in the log,
  the link shows offline in those words, and each caller that sends one unasked (a change of
  runs at once, a reattach, a cancelled claim, a removal) logs its refusal. The store is
  connected once, at the app's start, so it answers again only once the app is opened again.
  The app reads one count from whichever
  runs the runner, the helper's store or the app's host (`main.ts`), and keep awake, the tray
  and the quit read that alone. A helper whose status has no `runs` (an older one, updated apart
  from the app) is `null`, never 0: nothing is held for it, the quit does not ask, and the window
  says "The protected copy of TinyAssets on this computer does not say when it runs agents, so
  it cannot be kept awake for them. Update it."

## The shared setting (`app/setting.ts`)

#6011's `RunsAtOnce` held the logic every kept setting needs: open (no keychain: not kept; an
unreadable seal: forgotten and said; a refused value: said), `set` (off forgets the file),
`kept`, `changed`. A boolean copy of it for keep awake would have been a hidden link, so it moved
into `Setting<T>`, a value held to a check given it (`Check<T>`, which throws for what it does not
take and gives null for off). `RunsAtOnce` is now its open (`runsAtOnce`, its words) and its view
(`most`); `KeepAwake` is its open (on as `true`, off as null, its words) and its hold. The
refusal by the helper is the one part only capacity uses, so it is `RunsAtOnce.refused`, said in
`helperRefused`'s words over `Setting`'s protected `standOff`, and no other setting can be refused
so; `capacity.test.ts`'s tests run unchanged against the move.

## What the build settled past the research

- **`app/lifecycle.ts`.** The research put the tray, the close and the quit in `main.ts`, and
  asked for a unit test of the quit (`runner/lifecycle.test.ts`). `main.ts` sets paths and takes
  the instance lock at its top, so no test can import it: the three live in `runOn`, which
  `main.ts` calls with the window once it is open.
- **`KeepAwake` is the setting.** It extends `Setting<true>` rather than wrapping one, so the
  window sets, reads and follows one object, as it does `RunsAtOnce`.
- **The words for two plural cases and three new states**, in §7's form:
  - the quit with two or more runs: "If you quit, TinyAssets stops them here and they do not
    finish. To let them finish, …" and "Quit and stop them";
  - a kept setting the keychain could not open: "Keep this computer awake, as this computer
    kept it, could not be read, so it was forgotten and is off. Turn it on again.";
  - a kept setting neither on nor off: "Keep this computer awake, as this computer kept it, is
    neither on nor off, so it is off now. Turn it on again.";
  - an older helper: the tray shows no status line, since any count would be a guess.
- **The tray's image keeps the mark's colours**, with its alpha from the mark's light parts
  (the ring, the mountain, the moon): macOS reads only a `Template` image's alpha and draws it
  in the menu bar's colour, and a Linux tray shows the colours, which a black template would
  hide on a dark panel.
- **The fixture records the blocker itself.** `test/window-fixture.cjs` is the window test's
  entry, so it wraps `powerSaveBlocker` before it imports `awake.ts`; no `-r test/awake.cjs`.
- **The second launch in `app.e2e.mjs`** is the Electron binary started again on the same data
  folder, which takes the single-instance path for real and exits 0.
- **The tray under CI, measured.** On the first push (run 48463613714, `ubuntu-latest`),
  `new Tray()` under `--ozone-platform=headless`, with no session bus, aborted Electron itself:
  Chromium's tray on Linux falls back from the status notifier to GTK's, and GTK, with no
  display, ends the process (`Gtk-ERROR **: Can't create a GtkStyleContext without a display
  connection`), a fatal error no `try` catches. So where Electron runs with no display
  (`--ozone-platform=headless`) the app makes no tray and says so in the log
  (`lifecycle.ts`), and `app.e2e.mjs` checks the rest: the close, the hide, the second
  launch, the words. The real tray is made where the Mac app is packaged: its launch check
  (`test/packaged.mjs` `launch`, on each macOS job's own window server, with no headless
  switch) holds the app's log to "the icon in the menu bar or tray is made, from" the staged
  `app.asar/app/tray/trayTemplate.png`, which is said only once the image read there is not
  empty, so a wrong `ICON` or an image not staged fails CI. `lifecycle.test.ts` proves the
  menu's contents, with Electron's `Tray` a stand-in. A Linux desktop's tray, and what the
  menu bar shows, wait on the founder's 7b line.

## How it was proved

- `runner/device.test.ts`: the runner tells 1 at a launch and 0 at its end.
- `runner/host.test.ts`: the host's count follows the running runner's word, is 0 once it
  exits and at once at an unpair, and ignores a runner told to stop.
- `runner/helper.test.ts`: the helper's status carries `runs`, 0 while no runner runs;
  `test/root-trials.ts`: a stand-in runner on the proven install says 2, the status says 2, and
  0 once the helper stops it.
- `runner/awake.test.ts`: off by default holds nothing; kept across a restart, off as no file,
  an unreadable seal forgotten and said, a kept value neither on nor off refused and said, no
  keychain keeping nothing; on with 0 runs holds nothing; a run starts one
  `prevent-app-suspension`, two hold one; the run's end, the off and the quit each let go; a
  start finding it on with a run going holds at once; a runner that does not say holds nothing.
- `runner/capacity.test.ts`: "Runs at once" on the shared module, its tests unchanged; and
  `HelperStore` reads its helper's count from the status, and none, never 0, where the status
  does not say one (an older helper); a count of 1, then forgotten, then the socket closed,
  reads 0 each time, and a real `KeepAwake` on that store lets go of its hold each time; at
  the socket's close an ask waiting is refused by name, as is each later one, the close is
  logged, the link goes offline in the refusal's words, and a later runs at once's refusal is
  logged.
- `runner/lifecycle.test.ts`: a quit with a run going asks in §7's words and stays at "Keep
  running", quits at "Quit and stop them", asks once while open, and never asks with no run,
  at a shutdown, for a runner that does not say, or once the window is gone; a paired window
  hides and an unpaired one
  closes; a second launch and the Dock show it; the tray's status, Show and Quit; a tray that
  cannot be made, or one with no display (headless), is said and the window still hides and
  shows; one made says so in the log, with its image's path.
- `test/packaged.mjs` `launch` (the packaged Mac app, CI's macOS jobs): the real tray made from
  the staged image.
- `test/window.e2e.mjs` (Electron, CI): off by default, its words and the closing words shown;
  turned on in the window; the blocker started with a run going, one for two runs, stopped at
  the last one's end; kept on across a restart; turned off, the blocker stopped; Quit
  TinyAssets in the window, with a run going, asks first (the app's own `window.ts`
  `answerQuit` and `lifecycle.ts`, the question stood in for), stays at Keep running, and quits
  at Quit and stop it.
- `test/app.e2e.mjs` (Electron, CI, the real `main.ts` and doors): unpaired, closing the window
  quits the app; paired, it hides, the app stays running and the owner's app still has the
  computer "on now", and a second launch shows the window again; the paired window says that
  closing keeps TinyAssets running; its Quit TinyAssets quits the app (exit 0), which opens
  paired again.
- Each mutation was run once against its test and failed it (the PR body holds the table).

## Owed

- [ ] Closing the window leaves a run going, keep-awake follows it, and a lid's sleep is `away`
  and resumed, on the founder's Mac: keep-awake turned on, and a long run placed on the
  computer; the window closed, the tray saying "1 run going here", and the run finishing;
  `pmset -g assertions` naming TinyAssets's `NoIdleSleepAssertion` while it runs, and none
  after; a second run with the lid closed past a minute on battery: the owner's app showing it
  away, then, the lid opened, the link online within a minute and the run going on to its end;
  a run with the window closed and keep-awake off, the screen left idle past its sleep time;
  Quit with a run going asking first (`live:` the founder's step 7b).
- [x] ~~A quit settles its runs honestly: the host asks the runner to stop (a `stop` message,
  not SIGTERM), the runner cancels each run and lets each post its end with a reason of its own
  ("TinyAssets was quit on this computer"), bounded by `END_MS`, then exits, so the object
  settles it at once instead of showing it "asleep … goes on" until the next start; the
  helper's path relays the same; the quit's question then says so
  (`untangle/desktop-quit-settles`).~~ Built in `desktop-quit-settles.md`, its reason's words
  "TinyAssets quit on your computer, so the run ended there before it finished".
- [x] ~~The helper's link wakes by its ping alone (`NODE_NET` has no `woke`), so it comes back
  about 30 to 60 s after a wake, inside "online again within a minute" but only just: the app's
  `powerMonitor` `resume` relayed to the helper as a `reattach`
  (`untangle/desktop-quit-settles`, or the helper's slice).~~ Left to the helper's own slice,
  owed anew below.
- [x] ~~The app connects to the helper again once its socket closes (the helper restarted or
  updated), so no owner is told to quit TinyAssets and open it again: `HelperStore` connects
  afresh, re-sends the owner's runs at once and `run`, and reads the status, until then
  refusing each ask by name as now (`HelperGone`) (`untangle/desktop-quit-settles`).~~ Left to
  the helper's own slice, owed anew below.
- [ ] The helper's link wakes by its ping alone (`NODE_NET` has no `woke`), so it comes back
  about 30 to 60 s after a wake, inside "online again within a minute" but only just: the app's
  `powerMonitor` `resume` relayed to the helper as a `reattach`
  (`untangle/desktop-helper-link`).
- [ ] The app connects to the helper again once its socket closes (the helper restarted or
  updated), so no owner is told to quit TinyAssets and open it again: `HelperStore` connects
  afresh, re-sends the owner's runs at once and `run`, and reads the status, until then
  refusing each ask by name as now (`HelperGone`) (`untangle/desktop-helper-link`).

## The research, in brief

- **What `prevent-app-suspension` holds** [E1][E2]: one device wake lock for every id the app
  starts. On macOS, `kIOPMAssertionTypeNoIdleSleep` [C1][A1]: "The system may still sleep for lid
  close, Apple menu, low battery, or other sleep reasons" [A2]; a closed laptop stays awake only
  in closed-display mode [A3]. On Linux, the XDG Inhibit portal or GNOME's `Inhibit` [C2], while
  logind ignores inhibitors at the lid by default [L1]. On Windows (later,
  `untangle/device-windows`), `PowerRequestExecutionRequired` [C3], which Modern Standby ends
  on battery [W1]. So the setting asks, never keeps, and the window says what it cannot stop.
- **App Nap** [A4]: a hidden app taking no IOKit assertion may be napped; holding the blocker
  only while a run is going is also what keeps the runner out of it then.
- **The tray** [E4]: a `Template` image on macOS; StatusNotifierItem or GtkStatusIcon on Linux,
  which vanilla GNOME does not show [G1][G2]; no API says whether the icon is shown.
- **What quits** [E5]: `before-quit` and `will-quit` can stop a quit, neither is sent at a
  Windows shutdown, and `powerMonitor` `shutdown` marks one on Linux and macOS.
- **The market**: Claude Code Desktop's "Keep computer awake", "Closing the laptop lid still
  puts it to sleep" [M1]; Codex's "Prevent sleep while running" [M2]; Docker Desktop quits from
  its tray and runs on with its window closed [D1].
- **Where the setting lives**: where it is enforced, on this computer; the owner's object never
  reads it, and already treats a sleeping device as `away` (ADR-040 decision 7). ADR-040's
  table row read as keeping a computer awake for work not yet placed; this setting holds only
  while a run is going here, so the row now says that.

## Sources (read 2026-12-10)

- [E1] Electron, `powerSaveBlocker`: https://www.electronjs.org/docs/latest/api/power-save-blocker
- [E2] Electron v45.3.2, `shell/browser/api/electron_api_power_save_blocker.cc`, at
  https://github.com/electron/electron/tree/v45.3.2 (its blob under that tag).
- [E3] Electron v45.3.2, `shell/browser/resources/mac/Info.plist` (no `NSAppSleepDisabled`).
- [E4] Electron, `Tray`: https://www.electronjs.org/docs/latest/api/tray
- [E5] Electron, `app` (`window-all-closed`, `before-quit`, `will-quit`, `activate`):
  https://www.electronjs.org/docs/latest/api/app
- [C1] Chromium, `services/device/wake_lock/power_save_blocker/power_save_blocker_mac.cc`.
- [C2] Chromium, `power_save_blocker_linux.cc`.
- [C3] Chromium, `power_save_blocker_win.cc`.
- [A1] Apple, `kIOPMAssertionTypeNoIdleSleep`:
  https://developer.apple.com/documentation/iokit/kiopmassertiontypenoidlesleep
- [A2] Apple, `kIOPMAssertionTypePreventUserIdleSystemSleep`:
  https://developer.apple.com/documentation/iokit/kiopmassertiontypepreventuseridlesystemsleep
- [A3] Apple, "Use your Mac notebook computer in closed-display mode with an external display"
  (not fetched: rate-limited); its requirements as quoted by
  https://eshop.macsales.com/blog/64640-how-to-use-your-mac-laptop-in-closed-display-clamshell-mode/
  and Apple Community https://discussions.apple.com/thread/256095951.
- [A4] Apple, Energy Efficiency Guide for Mac Apps, App Nap: developer.apple.com's library
  archive, `documentation/Performance/Conceptual/power_efficiency_guidelines_osx/AppNap.html`.
- [L1] systemd, `logind.conf(5)`:
  https://www.freedesktop.org/software/systemd/man/latest/logind.conf.html
- [W1] Microsoft, `PowerSetRequest` (2025-07-01):
  https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-powersetrequest
- [G1] GNOME wiki, Status Icon Migration: https://wiki.gnome.org/Initiatives/StatusIconMigration;
  GNOME bug 785956.
- [G2] Red Hat bug 1709401: https://bugzilla.redhat.com/show_bug.cgi?id=1709401
- [M1] Claude Code Desktop, scheduled tasks: https://code.claude.com/docs/en/desktop-scheduled-tasks
- [M2] ChatGPT / Codex settings: https://learn.chatgpt.com/docs/reference/settings
- [D1] Docker community forum, thread 145601, "Docker for Windows does not close completely,
  so can't be restarted": https://forums.docker.com/t/145601
- `platform/desktop/` on `main` at `06ae10d66`, and #6011 at `96e47894e`, then `08f19eaa4`.
