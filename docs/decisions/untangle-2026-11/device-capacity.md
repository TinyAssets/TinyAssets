# untangle/device-capacity as built (2026-12-10)

PR D of the device-install research (§6, read from `main` at `6bb7c11b9`, Fact 14): the
owner's "Runs at once" on this computer, the one setting `device-shell.md` §7 left owed. It
also carries two nits of review 6271559306 on #6009 (the sign-in's PR B): a sign-in's every
process ended at a quit, and a sign-out held in the one sign-in's slot.

## The design, as built

- **The setting** is the owner's own limit (Fact 15): off by default, so this computer takes
  as many runs at once as the platform allows (`RUNS_CEILING`); when set, a whole number from
  1 to `RUNS_CEILING`, or off again. Its range is defined once, beside the device's link
  (`contract/src/device.ts` `runsAtOnce`, which reads `RUNS_CEILING` from `control.ts`): the
  app's setting, its kept value and the helper's op all hold to it, and it throws for any
  other value, never clamps.
- **Kept** in the app's `userData` (`capacity.bin`) through the one store the app keeps there,
  the keychain's sealed file (`keychain.ts` `Kept`), so no new file format. Off is kept as no
  file. A kept value the keychain cannot open is forgotten, as that store forgets any, and
  said; one off the range is refused and said in the window (`capacity.ts` `REFUSED`), the
  runner handed no limit of the owner's meanwhile, and the file left until the owner sets it
  again (Fact 8). A computer with no keychain keeps nothing: the setting lasts until the app
  quits, and the window says so.
- **Sent** to the keychain runner at each `open` (its `capacity`, null for off) and at each
  change (the `{ type: "capacity" }` message), by the app's host (`runner-host.ts`). The
  protected install's helper takes it by one new op, `capacity`, held to the same range
  (`helper.ts`), keeps it per user in memory, and hands it to the runner it opens and to the
  running one by the same two messages over its pipe (`relay.ts`, `helped.ts`). The app asks
  the op at each connect, before `run`, and at each change (`store.ts`).
- **The runner** takes null as `RUNS_CEILING` and reattaches at a change (`device.ts`), as
  before; its own clamp is gone, since the app and the helper refuse what it clamped.
- **The window**: "Runs at once" in this computer's paired section, the value in force in
  words, a number box (1 to the ceiling) with "Set runs at once", and "Turn runs at once off"
  while one is set. A value off the range is refused at the window, said, and never asked.

## What the build settled past the research

- **Where the range lives.** `control.ts` holds the platform's control record; the setting
  belongs to the device's link, so its check is in `device.ts`, importing the ceiling, the
  one number.
- **The capacity rides `open`.** `DeviceOptions.capacity` already existed, unused by either
  starter; filling it at `open` hands a fresh runner the value before its first report, with
  no second reattach.
- **Three refusals, one check.** The window (the number box's own range, so no ask), the app's
  main process (`RunsAtOnce.set` and the kept value's read, by `runsAtOnce`) and the helper's
  op (`runsAtOnce` again). The host reads only the checked value. A limit the helper refuses,
  at the app's connect before `run` or at a change (an older helper, updated apart from the
  app, knows no such op), reaches the window as a refused kept value does: said
  (`RunsAtOnce.refused`, in `helperRefused`'s words, since `untangle/desktop-keep-awake` moved
  the kept setting into `setting.ts`), the value standing off, and the helper told off,
  so the window never shows a limit the helper's runner does not take. The kept value stays
  the owner's, asked again at the next start. A refusal answered after a later change, of a
  value no longer set, is only logged, so it never turns off a later value the helper took;
  so is a refused off, since the helper's runner takes the ceiling then all the same.
- **The helper keeps it in memory.** The app asks the op at each connect, so a helper
  restarted, or one new to this user, has it before the runner starts; the helper's state
  holds nothing of it.
- **A sign-out's waiting state** is the device's own, `signing_out`, told by the runner and
  shown by the window, never in the shared `SIGNIN_STATES`, which the doors and the owner's app
  read: a sign-out never leaves this computer.
- **A sign-in at a quit.** The runner's process exits at once after `halt` (`main.ts`), so
  `spawnBounded`'s later SIGKILL never comes. The test shows the group's SIGTERM alone ends
  `script` (and on macOS the `sh` and `cat` around it) and the CLI on its terminal, so `halt`
  is unchanged: no wait and no outright kill was needed.

## How it was proved

- `runner/capacity.test.ts`: off where none is kept; kept across a restart (a temp
  `userData`), off as no file; values off the range refused at the set, nothing changed; kept
  values off the range refused at the start, said, never clamped; an unreadable one forgotten
  and said; no keychain keeps nothing; a limit a stand-in helper refuses (`store.ts`), at the
  app's connect before `run` or at a change, said in the view and off, the helper told off;
  and a refusal of 7 answered after 3 was set leaves 3 in force.
- `runner/host.test.ts`: handed at each open and each change, off as null, nothing after stop.
- `runner/helper.test.ts`: the helper's op, as the user, takes off, 1, 12 and the ceiling, and
  refuses 0, 1001, 2.5, -1, "3" and none, saying why.
- `runner/device.test.ts`: a sign-in's every process gone within 2 s of its runner's process
  ending at SIGTERM (`halt`), long before the group's SIGKILL would come; a second sign-out,
  or a sign-in, asked while a sign-out runs is refused, the logout run once.
- `test/window.e2e.mjs` (Electron, CI): set in the window, 0 refused there unasked, 3 shown and
  handed; after a restart on the same `userData`, 3 shown and handed at the runner's `open`;
  turned off, handed as null. A sign-out going is shown waiting, with no button.
- `test/root-trials.ts`: the built runner, as installed, reports the capacity 3 the helper's op
  took, and the op refuses 0.
- Each mutation was run once against its test and failed it (the PR's body holds the table).

## Owed

Nothing. Off by default needs no founder's step.

## Sources (read 2026-12-10)

- The research, §6 and §8 (`device-install.research.md`), and `device-shell.md` §7.
- `platform/desktop/` and `platform/contract/src/` on `main` at `6bb7c11b9`.
- Review 6271559306 on #6009, threads 4865623180 and 4865623188.
