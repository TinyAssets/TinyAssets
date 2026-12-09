# pid-lock-platforms as built (2026-12-09)

`untangle/pid-lock-platforms`. The runner's one lock (`platform/sandbox/runner/core/pid-lock.ts`)
read Linux's `/proc` for this boot's id and a process's start, and threw without them. The
desktop runner already takes it through `withStore` (`core/session.ts`, `makeHome`/`keepHome`),
so every desktop key run on a Mac failed; #5992 (`untangle/device-sync-3`) makes every device
run take it and records CLI processes in its form (`processLine`). Nothing caught it: the
macOS workflow ran no lock.

## Research (2026-12-09, main at 34360610d)

**Where the desktop app ships.** The platform's protected install builds and verifies releases
for `linux-x64`, `linux-arm64`, `darwin-x64` and `darwin-arm64` alone
(`platform/desktop/install/runtime.ts`, `build-release.mjs`, `platform-desktop-release.yml`);
`install/system.ts` and `desktop/runner/layout.ts` refuse a Windows computer, naming
`untangle/device-windows` (`device-runner.md` §7, `device-root-install.md` §4). The Windows
release workflows (`desktop-chat-release.yml`, `desktop-chat-app.yml`) ship the old stack's
chat app (`desktop-app/`), which imports nothing of the runner. So: **Linux and macOS**;
Windows is owed with `untangle/device-windows`, and the lock refuses it loudly until then.

**What each system offers from Node, with no native addon:**

- **Linux:** the boot's id in `/proc/sys/kernel/random/boot_id` (a UUID); a process's start
  in `/proc/<pid>/stat`, field 22, clock ticks since boot; alive by `kill(pid, 0)`.
- **macOS:** the boot's id from `sysctl -n kern.bootsessionuuid` (a UUID made at each boot);
  a process's start from `ps -o lstart= -p <pid>`, the kernel's `p_starttime`, to the
  second; alive by `kill(pid, 0)`.
- **Windows:** no boot id or process start without a shell-out to PowerShell or WMI
  (`LastBootUpTime`, `CreationDate`); alive by `kill(pid, 0)` (Node opens the process).

Weighed and refused on macOS:

- `kern.boottime`: the kernel moves it when the wall clock is set, so one boot could read as
  two.
- `ps -o etime` (and `etimes`, which macOS's `ps` lacks): elapsed time, so a start worked out
  as now less it moves by a second either side as it is read.
- `sysctl kern.proc.pid.<pid>` (the microsecond `p_starttime`): `sysctl(8)` prints the
  struct only as raw bytes, its layout the kernel's.

`lstart` prints C's `%c` in the locale's form and the zone's time, so the lock runs `ps` (and
`sysctl`) with `LC_ALL=C TZ=UTC0` and absolute paths, reading the same text whatever the
caller's environment, and turns it into seconds since the epoch. The second's precision leaves
one residual: a pid reused within the same second, which macOS's sequential pids (to 99999)
do not do.

`kill(pid, 0)` fails with `EPERM` for a live process of another user (macOS's pid 1, run as
root, from the runner's user): the old `alive` read that as dead, so a lock held by another
user's live process would be taken over. It now reads `EPERM` as alive, on Linux too, where
the root runner never met it. The one residual: a lock in an earlier runner's form, naming no
start (`<pid> <boot>`), whose pid another user's process has taken since, is held until that
process exits, where before it was taken over at once. No taker meets it today: the in-VM
runner is root, and macOS never wrote that form (its lock threw); a non-root Linux taker would.

**How often the lock is read.** `withStore` (each home made and kept, each sign-in and
sign-out), a pool user's take (`users.ts`), the carry-out and forwarder records
(`runner.ts`, Linux VM only), and with #5992 each device run's hold. A take reads the boot
once and its own start once, and a live holder's start once per try; a wait tries at most
every second. On macOS each start is one `ps` (a few milliseconds), affordable; the boot id
is read once per process and kept, as it cannot change while the process lives.

## As built

- **Each system as data, one code path:** `SYSTEMS` in `pid-lock.ts`, by Node's name for the
  system: where its boot id is read (`{ file }` or `{ argv }`), where a process's start is
  read, and how the start is found in what is read. `bootId`, `startOf`, `holderLine` and
  every take read through it alone (`read`, `systemOf`). Linux's entry reads exactly what the
  lock read before, so a Linux lock file is byte for byte the same.
- **Loud:** a system with no entry (Windows) refuses every lock, naming
  `untangle/device-windows`. A command that fails, or a `ps` start in any form but C's (a
  date no calendar has, or a weekday not its date's, included), throws;
  only "no such file" or "no such process" (`ps` exit 1, printing nothing) reads as gone.
- `startOf` is exported: #5992's `processLine` and the tests read a process as the lock does.

## Proof

- `pid-lock.test.ts` runs every case on both systems: Linux in the root suite, macOS in
  `platform-lock-macos.yml` `process-lock`, a workflow of its own so a lock change runs no
  other macOS job; a change to the lock, its test, the runner project's file picking
  (`sandbox/vitest.config.ts`, `ci/project.ts`, `ci/classes.ts`, the setup file
  `ci/class-check.ts`), the package files, the lockfile or the workflow runs it. The rest of
  what those configs import is left out, the residual its header names.
  Its pid-1 start case is now a live child holder, so it reads no `/proc` itself; the
  boot-id-hidden case, which needs a Linux mount namespace, is `pid-lock-boot.test.ts`.
- Each system's parsing is unit-tested on text in its documented form; the macOS job reads
  the real `sysctl` and `ps`. Two readers in other zones and locales must read a live pid's
  start as this process does, which should hold `COMMAND_ENV` on macOS: read from the code
  (each reader's `ps` start, in its locale's form, fails `LSTART`; were the locale ignored, the
  New York reader's would be off by its zone's offset), as no Mac run of M10
  (`env: process.env`) has shown it. Linux's `/proc` reads no environment, so
  there the case cannot fail.
