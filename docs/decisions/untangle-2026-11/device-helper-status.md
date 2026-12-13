# untangle/device-helper-status as built (2026-12-13)

The owed line of `device-root-install.md` (its Owed, "Found here, from before"): the app reads
the helper's `status` every 2 seconds for the link's state, and each `status` ran the whole
install proof. Researched first as its own step (Fact 14), then built on `main` at `6c9582304`.

## Verdict

The proof is a fact about the install, which only root changes, and the installer restarts
the helper after an install (except under `--no-unit`, which installs no service). So the
helper keeps its last proof and `status` answers that one. A proof is taken
afresh only at a runner's start (the gate it already was, unchanged), or at the first `status`
before any start. The 2 s poll stays, and reads only what the helper already holds in memory:
the link, the runs, the engines and the last sign-in report. The window's install line now
shows the last proof the helper took (at a runner's start, or the first `status`), and no
longer a newer one that started nothing. That proof is the whole helper's: each runner
vouches with the proof its own start took, so with two users on one Mac, B's refused start
can show `tampered` in A's window while A's running runner still vouches `proven`, and
before any start the kept proof vouches for nothing.

## What the repo decides

- `device-root-install.md` §6–§7: the helper starts a user's runner "only once the install is
  proven at that start", and a report names no tier unless that proof is `proven` (`vouched`).
  The proof is the gate at the runner's start. Nothing in the repo asks for it between starts.
- The threat model (§6, §7) is a process of the user's, never root. Every way to change what the
  proof finds needs root (a file root owns, an ACL, `kernel.yama.ptrace_scope`) or a reboot
  (SIP).
- `install/install.ts:168-184`: the installer swaps the root, then stops and starts the
  helper's service. Every install or update, bar `--no-unit`, is a new helper process.
- Direction 8, Fact 8: fail loudly, and never show a state the system doesn't hold.

## What the code did (main at `6c9582304`)

- `helper/helper.ts:383-384`: `status` answered `this.status(uid)`. Its `:484-494` built the
  status with `install: this.prove()`. Its `:299-304` proved with each engine's entry hashed too.
- `install/proof.ts:128-209` (`proveInstall`):
  - `realpath` and `lstat` of every folder from `/` down;
  - a walk of the whole install tree, every entry `lstat`ed;
  - the ACL check;
  - the manifest read, and a SHA-256 of `runtime/node`, both `lib/*.mjs` and each engine's
    entry;
  - the protection check.
- `install/system.ts:328-338` (macOS): the ACL check runs `ls -led` over the chain and
  `/bin/bash -c "ls -leaR … | awk"` over the whole tree. The protection check runs
  `csrutil status` and `codesign --display` twice. That makes five processes per proof.
- Measured here: one SHA-256 of a 124 MB Node binary takes about 150 ms on this host. Every 2 s,
  that alone keeps a core about 7.5% busy, before the walk and the five processes. While the
  app runs paired, it runs the whole time.

### Every caller of the helper's `status`, and what it needs

| Caller | Where (main) | Needs |
|---|---|---|
| The app's attach, at each connection | `app/store.ts:359` `#attach` → `#took` | helper key, fingerprint, pairing, install (the window), runs/engines/sign-in |
| The app's start | `app/store.ts:556-568` `open` | the pairing |
| The app's keep, after a claim | `app/store.ts:571-573` `keep` | the pairing |
| The app's poll, every `STATUS_MS` (2 s) | `app/store.ts:631-652` `HelperLink` → `linkState` `:615` → `#status` → `#took` `:493` | the link's state; through `#took`, runs (keep awake, the tray, the quit), engines and sign-in (the window) |
| The window | `app/pairing.ts:212` `install()`, `runsHere()` | the install's state, as `#took` last kept it |
| `runner/helper.test.ts:71` | the real helper, on a socket | runner, runs, engines, sign-in |
| `runner/capacity.test.ts:488,505` | a stand-in helper | its own canned status |
| `runner/helper-stop.test.ts:46` | mocks `proveInstall` | (none from the proof) |
| `test/root-trials.ts:614-912` | `helper.status(uid)` in-process | runner, runs, engines, sign-in, link |
| `test/root-trials.ts:1306-1322` | a fresh helper on a changed install, then `status`, `run`, `status` | the install's state at that helper's first status |
| `test/root-macos.ts:238-256` | the launchd helper's first `status` | the install's state, compared with a direct `proveInstall` |

The installer CLI (`install/main.ts`) and the runner (`runner/helped.ts`, which is told
`install` in its `open` message at `#start`) never ask `status`. The proof's other caller is
`#start` (`helper.ts:521`), which is the gate.

So the poll needs only the helper's in-memory state, at the app's pace. The install's state
needs the pace at which it can change: at a helper's start, and when root acts. The one place
the proof must be fresh is a runner's start.

## Outside facts

- Apple's energy guide: a timer's wakeups "prevent the CPU from going to or staying in the idle
  state", and apps should "respond to events instead" of polling for state changes [O1]. Here
  the wakeup is the app's, and it stays. What goes is the work each wakeup did in the helper.
- Git avoids re-hashing a file by keeping its `lstat` data (mtime, ctime, inode, size, mode)
  and hashing again only when that data differs, with a "racily clean" guard for a change
  inside the timestamp's resolution [O2]. That still costs a walk of the tree, and the guard
  is a special case of its own.

## Designs weighed

1. **Kept proof, taken afresh at each runner's start (chosen).** The proof stands until the
   install could have changed. That happens only when root acts, and the installer restarts
   the helper anyway (bar `--no-unit`; "What the build settled" names the window's lag). A runner's start is the gate and proves afresh, as it did. `status` reads the
   kept proof and proves only when none is kept yet. This adds no new op, field, timer or
   watcher.
2. **Two ops: a cheap link status and an expensive `proof` for the window.** The app would still
   need the proof at some pace of its own, so this adds a second timer, or a rule for when to
   ask, plus a second message shape. The proof would still be retaken with nothing changed.
   Rejected.
3. **The proof cached by the tree's stat data, as git does [O2].** It still walks every entry
   every 2 s, and on macOS still runs `ls -leaR` over the tree, plus `csrutil` and `codesign`,
   whose answers no stat shows. It also adds a racy-mtime special case. Rejected.
4. **A filesystem watch on the install (FSEvents, inotify) invalidating the proof.** It sees
   only file changes, not SIP, ptrace scope or an ACL set on a parent, so it still needs the
   proof at starts. It is a second mechanism for what the restart already covers. Rejected.
5. **The helper pushing status changes instead of the app polling.** That would remove the
   app's wakeups too, but it needs unsolicited lines on the socket, a subscription's lifetime
   and a second reader in `Connection`. Once `status` is cheap, the 2 s wakeup costs
   microseconds over a local socket. Not taken: no cost left to justify it.

## Checked against the intent

- Cheap link state at the app's pace: the poll reads the helper's memory and one small file
  (`device.json`).
- The full proof only when the install could have changed or when asked: at each runner's start,
  which is each `run` ask (the app's attach, a reattach after the helper restarts, a new
  pairing). The installer restarts the helper (bar `--no-unit`), and the app reattaches and
  asks `run`.
- One place for each concern: the proof's freshness rule lives in `Helper#prove`'s callers alone
  (`#start` always proves; `status` reads `#proof`). The app's store is unchanged.

## What the build settled past the research

- **`prove()` was public, and `#start` was its one caller outside `status`.** It is now
  `#prove()`, which keeps what it found, so nothing else can take a proof without keeping it.
- **No eager proof in `listen()`.** It would make `status` depend on `listen` having run (a
  call order callers must know). The first `status` proves when none is kept instead. A fresh
  helper's first app attach costs two proofs (its `status`, then `run`'s start). Each later
  attach costs one.
- **A no-restart fix of the protection** (Linux's `sysctl kernel.yama.ptrace_scope=1`) shows in
  the window at the next runner's start (the app opened again), the same moment the helper
  would start a runner. Before this change the window flipped to `proven` within 2 s while the
  helper still started nothing until that same moment: a state the system didn't hold. A SIP
  change needs a reboot, and the installer restarts the helper, so neither waits.
- **The other direction: a stale `proven`.** Root can change the install while the helper
  runs without restarting it: removing `/opt/tinyassets` by hand, a package tool overwriting
  a file, `sysctl kernel.yama.ptrace_scope=0`, or the installer run with `--no-unit`
  (`install/main.ts` sets `service: false`, so `install.ts` restarts nothing). Before this
  change the window turned `tampered`, `missing` or `unprotected` within 2 s; now it says
  `proven` until the next runner's start, which proves afresh and refuses. A runner already
  started keeps running either way, as before. Only root can do any of these, and only the
  window reads the kept proof (`#start` proves afresh; the report vouches with the proof its
  start took), so the window's `proven` is the last proof's, not a fresh fact.

## How it was proved

- `runner/helper.test.ts`, "says the install's last proof, taken afresh at a runner's start,
  not at a status":
  - the first status proves (`missing`);
  - an install folder then appears that a fresh proof would call `tampered`, and the next
    status still says `missing`;
  - with a pairing held, `run` proves afresh and is refused as `tampered`;
  - the next status says `tampered`.
- Mutations, each run once against that test, each failing it:
  - `status` proving afresh (`install: this.#prove()`);
  - `#start` reusing the kept proof (`this.#proof ?? this.#prove()`).
- The root trials (`test/root-trials.ts`, Linux, as root) and the macOS root trial
  (`test/root-macos.ts`) ask a fresh helper's first `status`, so they read a fresh proof as
  before. They run on CI.

## Owed

- [ ] `live:` on the founder's Mac with the protected copy installed: the helper's CPU at rest
  with the app open and paired (`top -pid $(pgrep -f lib/helper.mjs)`, near 0%), folded into
  `device-root-install.md`'s first-install `live:` check.

## Sources (read 2026-12-13)

- [O1] Apple, Energy Efficiency Guide for Mac Apps, "Minimize Timer Usage":
  https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/Timers.html
- [O2] Git, "Use of index and Racy Git problem": https://git-scm.com/docs/racy-git
- `platform/desktop/` at `main` `6c9582304`.
