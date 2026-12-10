# untangle/desktop-helper-link as built (2026-12-10)

The two owed lines of `desktop-keep-awake.md` about the protected copy's helper: its link
woke by its ping alone, and the app never connected to it again once its socket closed. Built
from the research for `untangle/desktop-quit-settles` (Fact 14, 2026-12-10), its §3.3, §3.4
and §6 Part 2, read against #6013's head `10247876b`, and built on `main` at `4aa1da561`, once
#6013 merged. Part 1 (`untangle/desktop-quit-settles`, the stop) is built beside it and shares
no file with it.

## What it answers

- **The helper's link at a wake.** Only the app hears the system wake (`powerMonitor`'s
  `resume`); the helper's link runs on its own Node (`runner/link.ts` `NODE_NET`), which has
  none, so it came back only once its next ping went unanswered, about 30 to 60 s after a
  wake: inside "online again within a minute", but only just.
- **The helper restarted or updated.** `HelperStore` was connected once, at the app's start.
  Once its socket closed, every ask was refused (`HelperGone`) for as long as the app ran, the
  helper stopped the user's runner, and the owner was told to "quit TinyAssets and open it
  again".

## The design, as built

- **One backoff.** `runner/link.ts` exports `retryIn(failures)`, the capped (60 s)
  exponential backoff with full jitter that the link already used inline; the link and the
  store both wait by it.
- **The wake relay.** `HelperLink`, the app's view of the helper's link, takes the same wake
  the app's own link takes (`app/link.ts` `CHROMIUM.woke`), and at each one asks the helper
  to `reattach`, which opens the helper's link afresh (`deviceLink.reattach()` → `#reopen`).
  It gives the wake back at its `close()`. No new op: the helper already took `reattach`.
- **The live reconnect.** `HelperStore` holds its connection as replaceable state. A
  `Connection` is one socket and its waiting asks, each refused `HelperGone` at its close. A
  connection is attached once the helper has answered, in order, `status`, `capacity` (the
  owner's runs at once as they are then) and `run` (the session, so the helper starts the
  user's runner); until then the app's own asks are refused. One path (`#connect`) serves the
  app's start and every reconnect, and a connection that fails before it attaches is tried
  again by it as a lost one is. When an attached connection's socket closes (not by the app's
  own `close`), today's refusals stand (every waiting ask refused, the count 0, the close
  logged), and the store connects again after `retryIn`, for as long as the app runs, each
  kind of failure logged once. The backoff starts over at each attach.
- **The start survives a helper restarting under it.** `HelperStore.connect` returns null, as
  before, where no helper takes a first connection (none installed, or its socket refusing),
  so the app keeps the device itself; once one is taken, it waits for a connection to attach,
  tried again as above. The start's read of the kept device (`open`, which `main.ts` and
  `Pairing.open` call) waits for an attached connection and reads again at the next one if
  that one is lost first; every other ask is still refused while none is attached. So a
  restart or an update of the helper, at the start or after it, does not end the app.
- **The start's wait is bounded; the reconnect's is not.** Each of the start's waits for an
  attach stops at `START_MS` (30 s: past a helper restarting or updating, short of leaving a
  person looking at nothing). Past it the start fails with its own error, `HelperSilent`,
  which promises no reconnect: "TinyAssets could not start: the protected copy of TinyAssets
  on this computer did not answer the app as it started: open TinyAssets again, and if this
  keeps happening, install it again" (`main.ts`'s `stopped`), and the store tries no more:
  both waits (`connect`'s and `open`'s) end in the one bounded wait (`#attachedInTime`), which
  closes the store at the bound.
  After the start the window is up and says `HelperGone`'s words, so the store tries again
  for as long as the app runs. The difference has one reason: before anything is visible,
  failing loudly is the only way to tell the person (Fact 8).
- **The quit closes the store** (`main.ts`'s `will-quit` calls `helper?.close()`): the
  helper's session ends by the app's word, and no retry outlives the quit.
- **`HelperGone`'s words** lose "quit TinyAssets and open it again", which the reconnect
  removes: "the protected copy of TinyAssets on this computer is not answering the app just
  now; it connects again on its own".

## What the build settled past the research

- **A change of the runs at once while a connection attaches** goes on that connection, not
  refused: the store hands it on the newest connection, attached or attaching, so a change
  made between the handshake's `capacity` and its `run` is not lost. With no connection at
  all it is refused and logged, as before, and the next attach hands the value as it is then.
- **`changed` is told by the status read** (a change of the count), not at every reconnect:
  its listeners (keep awake, the tray, the quit) read the count alone, and the window reads
  the link's state through `HelperLink`'s poll, which reads the new connection unchanged.
- **A helper that takes the start's first connection and never answers again** cannot be told
  apart from one restarting, so only time tells: the start's bound (`START_MS`, above). The
  one case the code tells apart, no helper taking a first connection at all, still falls back
  to the keychain at once.
- **The quit's call sits in `main.ts`'s `will-quit`, where `main` has the quit today.**
  `untangle/desktop-quit-settles` (#6022) moves the quit into `lifecycle.ts`; whichever of the
  two merges second carries the call there.
- **`CHROMIUM` is typed by `satisfies LinkNet`**, so its `woke` is known to be there and
  `HelperLink` calls it with no fallback for a network that has none.
- **`runner-host.ts`'s restart backoff** (the same two constants and formula) is left to
  `untangle/desktop-quit-settles`, which touches that file; whichever of the two merges second
  moves it onto `retryIn`, as the research splits it.

## How it was proved

- `runner/capacity.test.ts` (the stand-in helper on its socket):
  - an ask waiting at the socket's close and each new one refused by name, the link offline
    in those words, the close logged, a later runs at once refused and logged; the helper
    started again, the store connects on its own (its jitter stubbed to 0) and asks `status`,
    `capacity` with the value set while it was gone, then `run`; asks are answered again, the
    count read anew from the new runner, the tries that found no helper logged once, and the
    start's read of the device, asked while none was attached, answered at the attach;
  - a first connection the helper closes before it attaches is tried again, and the start
    waits for it, never ends;
  - a helper that takes the start's connection and never answers fails the start with
    `HelperSilent` at `START_MS` and not a moment before (a fake clock), no timer left;
  - a helper lost under the start's read of the device, and away past `START_MS`, fails that
    read with `HelperSilent`, and the store's next try is gone with it (a fake clock);
  - a runs at once set while the helper holds its answer to `run` is handed on that attaching
    connection;
  - `powerMonitor`'s `resume` makes the pairing's `HelperLink` ask the helper `reattach`, and
    none once it is closed;
  - `retryIn` doubles its ceiling from 2 s and stops at 60 s.
- Each mutation was run once against its test and failed it (the PR body holds the table).

## Owed

- [x] `app/runner-host.ts`'s restart backoff (`FIRST_S`, `MOST_S` and its full-jitter
  formula) moved onto `runner/link.ts` `retryIn`, so one backoff serves the link, the store
  and the runner host (`untangle/desktop-quit-settles`, or whichever of it and
  `untangle/desktop-helper-link` merges second). Done in `untangle/desktop-quit-settles`.
- [ ] The helper's link back within seconds of a wake, and the app connected again to a
  restarted helper, on a Mac with the protected copy installed (`live:` the founder's step
  7b).

## The research, in brief

- **[E]** Only the app hears the wake; Node gives a root daemon no wake event, and `NODE_NET`
  has no `woke`. A wake reopens the app's own link at once (`Link.#woke` → `#reopen`).
- **[E]** `HelperStore` was "connected once, at the app's start"; its socket's `close` set
  `#gone` for good. `HelperLink` polled `status` every 2 s and had no wake listener.
- **[E]** The backoff's constants and formula were copied in `runner/link.ts` and
  `app/runner-host.ts`; a reconnect would have added a third.
- **[I]** The wake relay brings the helper's link back at the wake instead of after the next
  missed ping (30 to 60 s). A socket path gone (the protected copy uninstalled) keeps retrying
  at the cap, which is right: the window says the protected copy's state, and a reinstall is
  picked up.

## Sources (read 2026-12-10)

- [E5] Electron, `powerMonitor` (`resume`): https://www.electronjs.org/docs/latest/api/power-monitor
- The keep-awake research (`desktop-keep-awake.md`, its §5.2 on the helper's wake).
- `platform/desktop/` at #6013's head `10247876b`, and `main` at `4aa1da561`.
