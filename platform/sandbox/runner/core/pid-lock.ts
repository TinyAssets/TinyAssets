/**
 * The one lock the runner takes (an engine's store, a pool user, the sync agent's turn): a
 * file naming its holder, `<pid> <boot> <start>` (`holderLine`; a lock of an earlier runner's
 * names no start), made whole beside its name and linked into place, so no lock is ever seen
 * half made. A lock is taken over once its holder is gone: its process dead, of another boot
 * or an unknown one (a pid repeats after a reboot, which a lock on disk outlives), or begun at
 * another time than it names (a pid used again within the boot), by one taker alone
 * (`takeOver`). A taker that cannot read its own
 * boot's id takes nothing and fails loudly. A wait sleeps, so the waiter's event loop goes
 * on (a run's heartbeats), at `FIRST_MS` and backing off to at most `MOST_MS`, and fails
 * loudly past its bound.
 *
 * Each system names its boot and a process's start in its own way, read from its entry in
 * `SYSTEMS` alone (`docs/decisions/untangle-2026-11/pid-lock-platforms.md`): Linux and macOS,
 * every system the runner runs on. Any other refuses every lock, loudly (`systemOf`).
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, linkSync, lstatSync, openSync, readFileSync, rmSync,
         writeSync } from "node:fs";

/** A wait's first sleep. */
const FIRST_MS = 20;
/** A wait's longest sleep: each doubles from `FIRST_MS` up to it. */
const MOST_MS = 1_000;
/**
 * The longest a takeover's claim stands: a taker holds it for a few calls, so one older is a
 * taker's that died inside its takeover, and is let go. The residual: a taker stalled longer
 * than this inside its takeover (stopped, or its VM frozen) can let the lock be held twice,
 * since another may take it over meanwhile and the stalled one then removes it.
 */
const CLAIM_MS = 10_000;

/** Where a system's fact is read: a file, or what a command prints. */
type Source = { readonly file: string } | { readonly argv: readonly string[] };

/** How one system names its boot and a process's start. */
export interface ProcessSystem {
  /** Where this boot's id is read: made anew at each boot, the same all through it. */
  readonly boot: Source;
  /** Where the start of the process `pid` is read. */
  readonly start: (pid: number) => Source;
  /** The start, the same for the process's whole life, in what `start` read; or null. */
  readonly began: (text: string) => string | null;
}

/**
 * The environment a command reads in: `ps` prints a start in the locale's form and the zone's
 * time, so the C locale and UTC, which `lstartBegan` reads.
 */
const COMMAND_ENV = Object.freeze({ LC_ALL: "C", TZ: "UTC0" });

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov",
                "Dec"];
/** C's `%c`, as `ps -o lstart` prints a start: `Wed Dec  9 10:11:12 2026`. */
const LSTART = new RegExp(`^(?:${DAYS.join("|")}) (${MONTHS.join("|")}) +` +
                          "([0-9]{1,2}) ([0-9]{2}):([0-9]{2}):([0-9]{2}) ([0-9]{4})$");

/** `date` in C's `%c`, its day of the month padded with a space as `%e` pads it. */
function cDate(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${DAYS[date.getUTCDay()]!} ${MONTHS[date.getUTCMonth()]!} ` +
    `${String(date.getUTCDate()).padStart(2, " ")} ${two(date.getUTCHours())}:` +
    `${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} ${date.getUTCFullYear()}`;
}

/** A process's start in its `/proc/<pid>/stat`: clock ticks since boot, its 22nd field. */
function statBegan(stat: string): string | null {
  // The fields after the command's name, which may hold spaces, closed by its last `)`.
  return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
}

/**
 * A process's start as `ps -o lstart=` prints it in `COMMAND_ENV`: seconds since the epoch,
 * the second the kernel recorded it began. Any other form is refused loudly.
 */
function lstartBegan(text: string): string {
  const found = LSTART.exec(text.trim());
  if (found === null) {
    throw new Error(`ps names a process's start ${JSON.stringify(text)}, not in C's form`);
  }
  const [, month, day, hour, minute, second, year] = found;
  const at = Date.UTC(Number(year), MONTHS.indexOf(month!), Number(day), Number(hour),
                      Number(minute), Number(second));
  // Date.UTC rolls a day, hour or minute past its end over in silence (`Feb 30` is `Mar 2`),
  // and the weekday is not its input: the date written back must be the text read.
  if (cDate(new Date(at)) !== text.trim()) {
    throw new Error(`ps names a process's start ${JSON.stringify(text)}, not a date in C's form`);
  }
  return String(at / 1000);
}

/**
 * Each system the runner runs on, by Node's name for it. Linux: the kernel's boot id and a
 * process's start in ticks since boot (`/proc`). macOS: the kernel's boot session UUID
 * (`kern.bootsessionuuid`) and the start the kernel recorded, to the second (`ps`).
 */
const SYSTEMS: Readonly<Record<string, ProcessSystem>> = Object.freeze({
  linux: {
    boot: { file: "/proc/sys/kernel/random/boot_id" },
    start: (pid) => ({ file: `/proc/${pid}/stat` }),
    began: statBegan,
  },
  darwin: {
    boot: { argv: ["/usr/sbin/sysctl", "-n", "kern.bootsessionuuid"] },
    start: (pid) => ({ argv: ["/bin/ps", "-o", "lstart=", "-p", String(pid)] }),
    began: lstartBegan,
  },
});

/**
 * The system `platform` names, or a loud refusal: a system whose boot and process starts the
 * lock cannot read would take a lock that does not lock.
 */
export function systemOf(platform: string): ProcessSystem {
  if (!Object.hasOwn(SYSTEMS, platform)) {
    throw new Error(`a ${platform} computer names no boot or process start the runner's lock ` +
                    "reads, so it takes no lock (untangle/device-windows)");
  }
  return SYSTEMS[platform]!;
}

/**
 * What `source` holds, or null where it names nothing: no such file, or a command that
 * found no such process (exit 1, printing nothing). Anything else fails loudly.
 */
function read(source: Source): string | null {
  if ("file" in source) {
    try {
      return readFileSync(source.file, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ESRCH") {
        return null;
      }
      throw error;
    }
  }
  const [command, ...args] = source.argv;
  const done = spawnSync(command!, args, { encoding: "utf8", env: COMMAND_ENV });
  if (done.error !== undefined) {
    throw done.error;
  }
  if (done.status === 0) {
    return done.stdout;
  }
  if (done.status === 1 && done.stdout.trim() === "" && done.stderr.trim() === "") {
    return null;
  }
  throw new Error(`${source.argv.join(" ")} failed (exit ${String(done.status)}, ` +
                  `signal ${String(done.signal)}): ${done.stderr.trim()}`);
}

/** Whether `pid` names a running process (one this process may not signal is running). */
export function alive(pid: number | null): boolean {
  if (pid === null || !Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** This boot's id, once read: it is the same all through this process's life. */
let thisBoot: string | undefined;

/**
 * This boot's id: a pid names a process only within the boot it was taken in. Unreadable or
 * empty, it throws: without it no lock tells a live holder of this boot from a gone one.
 */
export function bootId(): string {
  if (thisBoot === undefined) {
    const source = systemOf(process.platform).boot;
    const text = read(source);
    if (text === null) {
      throw new Error(`this boot's id cannot be read (${JSON.stringify(source)}): no lock can ` +
                      "be taken without it");
    }
    const id = text.trim();
    if (id === "") {
      throw new Error("this boot's id reads empty: no lock can be taken without it");
    }
    thisBoot = id;
  }
  return thisBoot;
}

/**
 * Whether the lock at `path` has a holder still there (none, or one gone, is free). A holder
 * of another boot, or of one its lock does not name, is gone.
 */
function held(path: string, boot: string): boolean {
  return holderOf(path, boot) !== null;
}

/**
 * The pid a file of the lock's form (`holderLine`) names while that process lives in this boot,
 * begun when the file says.
 */
export function liveHolder(path: string): number | null {
  return holderOf(path, bootId());
}

/** This process as a lock names its holder: its pid, this boot's id and its start. */
export function holderLine(): string {
  return processLine(process.pid);
}

/**
 * A process named as a lock names its holder (`holderLine`), which `liveHolder` reads back
 * while that very process lives: a device's record of its CLI (`run.ts` `#spawn`).
 */
export function processLine(pid: number): string {
  return `${pid} ${bootId()} ${String(startOf(pid))}`;
}

/**
 * What a line of `processLine`'s form says now of the process it names: that very process,
 * living (`same`); gone (dead, of another boot, or its pid another process's, begun at another
 * time); or not known (`unknown`: its start, or the line's, unreadable), which no caller may
 * take for either.
 */
export function processNamed(line: string): "same" | "gone" | "unknown" {
  const [pid, boot, began] = line.split(" ");
  const id = Number(pid);
  if (boot !== bootId() || !alive(id)) {
    return "gone";
  }
  const now = startOf(id);
  if (began === undefined || began === "null" || now === null) {
    return "unknown";
  }
  return now === began ? "same" : "gone";
}

/** A process's start, as its system names it (`SYSTEMS`), or null when there is none. */
export function startOf(pid: number): string | null {
  const system = systemOf(process.platform);
  const text = read(system.start(pid));
  return text === null ? null : system.began(text);
}

function holderOf(path: string, boot: string): number | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
  const [pid, of, began] = text.split(" ");
  return of === boot && alive(Number(pid))
    && (began === undefined || startOf(Number(pid)) === began) ? Number(pid) : null;
}

/** The identity of the file at `path` (its inode), or null when there is none. */
function inode(path: string): string | null {
  try {
    return String(lstatSync(path, { bigint: true }).ino);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/**
 * A gone holder's lock (the file `lock` at `path`) removed by one taker alone. Its claim is a
 * second name for that very file (`<path>.<lock>.gone`), which only one taker can make; the
 * lock goes only while the claim names that file, its holder still gone, and `path` still
 * names it, so a taker that read the gone holder never removes a lock another took since.
 * False while another taker's claim stands (that taker takes the lock).
 */
function takeOver(path: string, lock: string, boot: string): boolean {
  const claim = `${path}.${lock}.gone`;
  try {
    linkSync(path, claim);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return true;  // the lock went meanwhile: tried again
    }
    if (code !== "EEXIST") {
      throw error;
    }
    try {
      if (Date.now() - lstatSync(claim).ctimeMs > CLAIM_MS) {
        rmSync(claim, { force: true });  // its taker died inside its takeover
      }
    } catch {
      // let go meanwhile
    }
    return false;
  }
  try {
    if (inode(claim) === lock && !held(claim, boot) && inode(path) === lock) {
      rmSync(path, { force: true });
    }
  } finally {
    rmSync(claim, { force: true });
  }
  return true;
}

/** The lock taken now, or false while a holder still there keeps it (or another takes it). */
export function tryLock(path: string): boolean {
  const boot = bootId();
  const temp = `${path}.${randomBytes(6).toString("hex")}`;
  const fd = openSync(temp, "wx", 0o600);
  try {
    writeSync(fd, holderLine());
  } finally {
    closeSync(fd);
  }
  try {
    for (;;) {
      try {
        linkSync(temp, path);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
          throw error;
        }
      }
      const lock = inode(path);
      if (lock === null) {
        continue;  // let go meanwhile
      }
      if (held(path, boot) || !takeOver(path, lock, boot)) {
        return false;
      }
    }
  } finally {
    rmSync(temp, { force: true });
  }
}

export function unlock(path: string): void {
  rmSync(path, { force: true });
}

/**
 * `act` run holding the lock at `path`, waited for at most `waitMs` (unbounded: `Infinity`);
 * past it, `refused` is thrown. Each sleep doubles from `FIRST_MS` to `MOST_MS`.
 */
export async function withLock<T>(path: string, waitMs: number, refused: () => Error,
                                  act: () => T | Promise<T>): Promise<T> {
  const until = Date.now() + waitMs;
  for (let wait = FIRST_MS; !tryLock(path); wait = Math.min(wait * 2, MOST_MS)) {
    if (Date.now() >= until) {
      throw refused();
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  try {
    return await act();
  } finally {
    unlock(path);
  }
}
