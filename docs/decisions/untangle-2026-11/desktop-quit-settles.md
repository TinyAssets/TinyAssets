# untangle/desktop-quit-settles as built (2026-12-10)

The owed line of `desktop-keep-awake.md`: "A quit settles its runs honestly". Built from the
research (Fact 14, 2026-12-10), read against #6013's head `10247876b` and `main` at
`08f19eaa4`, its Part 1 alone, and built on `main` at `4aa1da561`, once #6013
(`untangle/desktop-keep-awake`) merged. Its research is summed up below, with its sources.

## What it answers

Before this PR, a quit stopped the app's runner by SIGTERM, whose handler `halt`ed every run's
CLI and exited at once, so no run's sync-out or end was posted. In the helper's path the app's
socket closed, and the helper SIGTERMed that user's runner the same way. The object made the
run `away` once its heartbeat lapsed, and the owner's app said "Your computer is asleep: this
run is paused. It goes on when your computer wakes." until the app's next start settled it
`device_lost`.

## The design, as built

- **One stop, in the runner** (`runner/device.ts` `stop()`). It puts a `ta.quit` frame
  (`QUIT_FRAME`) in each live run's outbox, so the run's next post carries it, then cancels
  each run through its own sequence (stage, sync out, post its end) and the sign-in going
  (`halt()`), refuses every launch from then on, and resolves once every run has ended and the
  forwarder has closed. `close()` is gone; `halt()` stays for the helper's pipe closing, when
  nothing can be posted.
- **Asked by a message, not a signal** [N1][E1]. Both hosts send `{ type: "stop" }` on the
  channel they have: the utility process's port (`runner/main.ts`) and the helper's fd 3 pipe
  (`runner/helped.ts`, `relay.ts`). A SIGTERM (the OS's, at a logout) takes the same path.
  Each entry exits 0 once the stop resolves, 1 if it threw (`runner/stop.ts` `exitStopped`).
  A revoke does not: with the key revoked nothing the runner holds can be posted, and its
  posters would hold for ever, so `helped.ts` halts its runs and exits at the word
  (`exitHalted`, as at its pipe closing), and the helper takes a revoked link through its own
  bounded `#stop` and starts no runner again on that key; a pairing claimed while it stops
  starts the new key's runner at its exit (the record's key, read then, not the old link's).
- **The bound is the host's**, `END_MS` (10 s), then SIGKILL, as before; no runner-side timer.
  `RunnerHost.stop()` (`app/runner-host.ts`) resolves at the runner's exit, and every `#end`
  (unpair, lost key, re-paired link) is the same stop. Each host logs the stop's time, from the
  `stop` sent to the exit: "this computer's runner stopped N ms after it was asked (exit 0)".
- **The helper relays the same stop** (`helper/helper.ts` `#stop`): it sends `stop` down the
  pipe and keeps the runner's link and call relay up until the runner exits, killing it past
  `END_MS`, so the runner's last posts still go out with the device key. The session's close,
  `forget`, a re-pairing claim and the helper's own `close()` (all users at once) each take it.
  A session opened while a runner is stopping starts the user's runner again at that runner's
  exit, so a relaunch within the bound is not left with none (the race of research §3.2).
- **The app's quit waits for the stop** (`app/lifecycle.ts`): `will-quit` is prevented until
  the stop settles, keep-awake let go at once, then `app.quit()` once; a stop that throws is
  logged and the quit goes on. At `powerMonitor` `shutdown` it calls `preventDefault()`, then
  `app.quit()`, Electron's documented pattern for delaying the system's terminate [E3][E4][E5].
  `main.ts` passes the stop as `helper?.close()` (the session ended deliberately, so
  `HelperStore.close()` has its first real caller) and `host.stop()`.
- **The owner** (`owner/src/runs.ts`) reads `ta.quit` only from a run at a device
  (`atDevice`); a sandbox's runner is untrusted and its frame changes nothing. The batch keeps
  `code = device_quit` on the live row, after `tool_deferred` and `vendor_limit`. At the run's
  end it settles `failed` `device_quit`, or `cancelled` if its owner stopped it first (the
  settle's SQL, unchanged). If the end never comes (the bound passed mid sync-out, or a
  shutdown cut it), the heartbeat's lapse settles it `unknown` `device_quit`, never `away`. A
  run that took no `ta.quit` (offline at the quit) keeps today's `away` path. No field is added
  to the end message.
- **One list of a device run's ends**: `contract/src/device.ts` `DEVICE_ENDS`
  (`device_lost`, `device_revoked`, `away_bound`, `device_quit`). `runs.ts`, `devices.ts` and
  their tests import from it; the owner's app's `DEVICE_ENDED` (`doors/app/app.js`, formerly
  `AWAY_ENDED`) is held to it by `app-pages.test.ts`, as `NOT_STARTED` is to `START_CODES`.
- **The owner's words**: "TinyAssets quit on your computer, so the run ended there before it
  finished", leading any error the run left (a CLI killed mid-call may print one). The run's
  log shows the frame as "TinyAssets quit on this computer: this run stops here."
  (`doors/app/view.js`).
- **The quit's question says so** (§2.6): one run, "If you quit, TinyAssets stops it here and
  it ends unfinished, marked as stopped because TinyAssets quit. To let it finish, close the
  window instead: TinyAssets keeps running without it."; more, the same in the plural. The
  buttons are unchanged.

## What the build settled past the research

- **`END_MS` lives in `runner/stop.ts`, not `runner/device.ts`.** The research put it beside
  `stop()`. The app's main process imports `END_MS` (`runner-host.ts`), and runs unbundled
  under Node's type stripping in `window-fixture.cjs` and `app.e2e.mjs`, where `device.ts`
  cannot load (its imports are the bundler's, extensionless). So `stop.ts` holds the bound and
  `exitStopped` (the three entries' one "stop, then exit"), importing only the runner's type;
  the helper, the host and the root trials import the one value from it.
- **`device_quit` only on a failed end.** The research's settle chain read `quit ? device_quit`
  after `vendor_limit`; the build reads `failed && quit`, so a run whose CLI finished cleanly
  inside the quit's bound keeps its plain end, never a quit's reason on a success.
- **The quit is asked again from the next turn, never from the `will-quit` it held.** Electron
  runs the handler's microtasks before `Browser::NotifyAndShutdown` lets go of a prevented
  quit (`is_quitting_` still set), so an `app.quit()` made there is dropped. A stop already
  settled (no runner, as in a signed-out app) made exactly that call, and the packaged Mac
  app's launch check hung at its SIGTERM (CI run 48507554129). The quit is now asked by
  `setImmediate`, and `lifecycle.test.ts` holds it.
- **The helper's own close starts nothing again.** `close()` sets `#closing` before it stops its
  users' runners, so the restart after a stopping exit is only for a session still open.
- **One backoff.** `untangle/desktop-helper-link` (#6021) merged first, with the shared
  `retryIn` (`runner/link.ts`), so this PR, merging second, moved `runner-host.ts`'s own
  `FIRST_S`/`MOST_S` copy onto it, as the research has it, and ticked that PR's owed line.
  #6021's `helper?.close()` in `main.ts`'s `will-quit` is the stop's own first call here, so
  the quit stays one path (`lifecycle.ts`), the helper's session ended once beside the runner's
  stop.

## Known edges

- **A deferred or vendor-limited run that is quit** keeps its sticky code (`tool_deferred`,
  `vendor_limit` come first in the chain), so its lapse falls back to `away`, as before; a
  vendor-limited one whose end comes settles `vendor_limit`; a deferred one whose end comes in
  a later batch than its `ta.quit` settles `exit`.
- **A quit run whose app starts again within its lapse** (about 60 s) is settled by the
  device's report without it, `unknown` `device_lost`, before its lapse reads `device_quit`.
- **A Linux shutdown** cuts the settle at logind's `InhibitDelayMaxSec=` (5 s by default) [L1]
  [E6]; the `ta.quit` frame, posted within about 250 ms, is what settles the run then.
- **A quit while offline**: the runner's `stop()` waits on its held posts, which cannot go
  out, so the host's bound ends it: SIGKILL at `END_MS`, the app gone about 10 s after the
  quit. No `ta.quit` reaches the owner, so the run takes the `away` path until the app's next
  start, whose device report settles it `unknown` `device_lost`, as the owed live step says.
- **A revoke in the app** (`runner-host.ts` `#end` at the lost key) is the same stop, so its
  runner, whose posts are held too, is ended by the same bound, 10 s after the revoke.
- **Windows** sends no `before-quit` or `will-quit` at a shutdown or logout [E2]: recorded for
  `untangle/device-windows`; nothing changes there.

## How it was proved

- `runner/device.test.ts` (the pi stand-in CLI and stand-in doors): at its stop the runner tells
  each live run TinyAssets quit (`ta.quit` first in its posted frames), ends it through its own
  end (its sync report and `end` posted), and resolves only once it has; a launch meanwhile
  starts nothing; a SIGTERM gives the same frames and exits 0.
- `runner/host.test.ts` (a stand-in `utilityProcess`): `stop()` posts `{ type: "stop" }` and
  never a signal, resolves only at the exit, at the quit and at an unpair alike, logs its time,
  and SIGKILLs past `END_MS`.
- `runner/device.test.ts`, `helped.ts` as built, on a pipe as the helper runs it: at its key
  revoked, a run live, it exits 0 with its run's CLI stopped, and no call went up after the
  revoke (no `ta.quit`, no sync out, no end), as a stop's would, only to be held.
- `runner/lifecycle.test.ts`: `will-quit` is prevented until the stop resolves, keep-awake let
  go, then `app.quit()` once and the next `will-quit` passes; a stop that fails is said and the
  quit goes on; `shutdown` calls `preventDefault()` and `app.quit()`; the question's new words.
- `owner/test/device-run.test.ts`: a device run's `ta.quit` then its end settles `failed`
  `device_quit` (in one post or two), a plain end `exit`; `ta.quit` then the lapse settles
  `unknown` `device_quit`, never `away`; stopped by its owner it is `cancelled`, quit or not; a
  sandbox runner's `ta.quit` changes nothing.
- `doors/test/app-pages.test.ts`: `DEVICE_ENDED`'s keys equal `DEVICE_ENDS`;
  `doors/guards/app-words.test.ts`: the frame's words.
- `test/root-trials.ts` (a stand-in runner on the proven install, as root): at the session's
  close the helper sends `stop`, still relays the runner's last call (a device report sent after
  `stop`, keyed) and only then stops it, inside `END_MS`; a runner deaf to `stop` is killed
  past `END_MS` (the helper's own "stopped N ms after it was asked (SIGKILL)" line), and a
  session opened meanwhile starts it again after that kill; a revoked key ends the user's
  runner, its runs held, inside its bound, and starts none again; a pairing claimed again while
  such a runner stops is answered paired, and the new key's runner starts after the kill, its
  link the new key's.
- `test/window-fixture.cjs` and `test/window.e2e.mjs`: the stand-in runner exits on `stop`.
- `test/app.e2e.mjs` (Electron, CI, the real `main.ts`, the real runner bundle, the doors in
  workerd): Quit TinyAssets in the paired window stops the runner by its `stop` (exit 0, not
  143) inside `END_MS`, its time logged, and a utility process's `net.fetch`, asked while the
  quit is held at `will-quit`, answers. Measured on the first push: see the PR body.
- Each mutation was run once against its test and failed it (the PR body holds the table).

## Owed

- [ ] A quit mid-run settles the run honestly on the founder's Mac: a run placed on the
  computer, TinyAssets quit with "Quit and stop it"; the owner's app showing the run "Failed
  … TinyAssets quit on your computer, so the run ended there before it finished" within a few
  seconds, never "Your computer is asleep"; the run's files synced as far as it got; the same
  quit with Wi-Fi off showing it paused, then settled `device_lost` at the next start; the
  app gone within 10 s of the quit (`live:` the founder's step 7b).

## The research, in brief

- **Why a message** [N1][E1]: Node's `subprocess.kill` on Windows terminates "forcefully and
  abruptly" whatever the signal, and Electron's `utilityProcess` `kill()` is SIGTERM on POSIX;
  a message on the channel each host already has is one protocol for every OS (Direction 2).
- **Whether a quit has time**: `before-quit` and `will-quit` each take `preventDefault()`, and
  `app.quit()` emits them again [E2]; a user's quit has no OS clock, so `END_MS` is all. At a
  macOS logout or shutdown, `preventDefault()` in `powerMonitor` `shutdown` stops the system's
  terminate [E3][E4][E5], inside Apple's two minutes [A1] (30 s seen, anecdotally [A2]). Linux
  holds a logind `delay` inhibitor [E6], capped at 5 s by default [L1]. launchd's
  `ExitTimeOut` is system-defined [A3], systemd's stop timeout 90 s [L2]; the app quits, ending
  its session, before either stops the helper.
- **Why the helper's runs end at the app's quit**: its socket is the user's session; a runner
  that outlived the app would run unseen, with no tray, no keep-awake and no Quit, and at a
  logout outside the user's login session.
- **The words** "TinyAssets quit", with no object: true at every stop that reaches the owner,
  the owner's quit, a logout, the app crashing in the helper's path, a protected copy restarting
  for an update; "your computer", as the owner's app says everywhere, since it may be read
  from a phone.
- **Split in two**: this PR is Part 1, the stop on both paths and the owner's reason, which the
  founder's step 7b needs; Part 2, `untangle/desktop-helper-link`, is the helper's reconnect and
  its wake relay, in the app's `store.ts`.

## Sources (read 2026-12-10)

- [N1] Node.js, `child_process`, `subprocess.kill([signal])`:
  https://nodejs.org/api/child_process.html#subprocesskillsignal
- [E1] Electron, `utilityProcess` (`child.kill()`, `postMessage`, `exit`):
  https://www.electronjs.org/docs/latest/api/utility-process
- [E2] Electron, `app` (`before-quit`, `will-quit`, `quit`, `app.quit()`, `app.exit()`, the
  Windows shutdown note): https://www.electronjs.org/docs/latest/api/app
- [E3] Electron v45.3.2, `shell/browser/mac/electron_application.mm` (`terminate:`,
  `willPowerOff:`) and `electron_application_delegate.mm` (the
  `NSWorkspaceWillPowerOffNotification` observer):
  https://github.com/electron/electron/tree/v45.3.2/shell/browser/mac
- [E4] Electron v45.3.2, `shell/browser/api/electron_api_power_monitor.cc`
  (`ShouldShutdown` = `return !Emit("shutdown")`) and `electron_api_power_monitor_mac.mm`.
- [E5] Electron, `powerMonitor` `shutdown`:
  https://www.electronjs.org/docs/latest/api/power-monitor
- [E6] Electron v45.3.2, `shell/browser/lib/power_observer_linux.cc` (the `shutdown` `delay`
  inhibitor, released unless prevented).
- [A1] Apple, Graceful Application Termination (retired), in Apple's documentation archive,
  its address split here to fit a line: `https://developer.apple.com/library/archive/` +
  `documentation/Cocoa/Conceptual/AppArchitecture/Tasks/GracefulAppTermination.html`
- [A2] Cocoa-dev, "Cancel application terminate on Logout/Shut Down" (anecdotal 30 s):
  https://lists.apple.com/archives/Cocoa-dev/2008/Aug/msg02475.html
- [A3] launchd.plist(5), `ExitTimeOut`:
  https://keith.github.io/xcode-man-pages/launchd.plist.5.html
- [L1] systemd, `logind.conf(5)` `InhibitDelayMaxSec=`:
  https://www.freedesktop.org/software/systemd/man/latest/logind.conf.html
- [L2] systemd, `systemd-system.conf(5)` `DefaultTimeoutStopSec=`:
  https://www.freedesktop.org/software/systemd/man/latest/systemd-system.conf.html
