/**
 * The runner's one lock (`pid-lock.ts`): held by a live holder of this boot alone; taken
 * over from a holder that is gone (dead, or of another or an unnamed boot), by one taker
 * alone however many race for it; waited for, sleeping, and refused loudly past the wait's bound.
 * Every case here runs on each system the runner runs on (Linux in the root suite, macOS in
 * `platform-lock-macos.yml` `process-lock`); what only Linux can show is in
 * `pid-lock-boot.test.ts`.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  alive, bootId, holderLine, processLine, processNamed, startOf, systemOf, tryLock, unlock,
  withLock,
} from "./pid-lock";

const LOCK_MODULE = join(import.meta.dirname, "pid-lock.ts");

const dirs: string[] = [];
const children: ChildProcess[] = [];
function lockPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "ta-lock-"));
  dirs.push(dir);
  return join(dir, "lock");
}
afterEach(() => {
  for (const child of children.splice(0)) {
    child.kill("SIGKILL");
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A pid no process holds now: a child's, once it has exited. */
function deadPid(): number {
  return Number(spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"],
                          { encoding: "utf8" }).stdout);
}

/** A live process of its own that has taken the lock at `lock`, until the test ends. */
async function childHolding(lock: string): Promise<ChildProcess> {
  const holder = `
    const { tryLock } = await import(process.argv[1]);
    process.stdout.write(tryLock(process.argv[2]) ? "1" : "0");
    process.stdin.resume();`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", holder, LOCK_MODULE, lock],
                      { stdio: ["pipe", "pipe", "inherit"] });
  children.push(child);
  const said = await new Promise<string>((resolve, reject) => {
    child.stdout!.once("data", (data: Buffer) => resolve(data.toString("utf8")));
    child.once("exit", (code) => reject(new Error(`the holder exited (${String(code)})`)));
  });
  expect(said).toBe("1");
  return child;
}

/** A live process of its own, idle until the test ends. */
async function liveChild(): Promise<number> {
  const child = spawn(process.execPath, ["-e", "process.stdin.resume()"],
                      { stdio: ["pipe", "ignore", "inherit"] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  return child.pid!;
}

/** This boot's id as a process of its own reads it, anew. */
function bootInChild(): string {
  const reader = "const { bootId } = await import(process.argv[1]); " +
    "process.stdout.write(bootId());";
  const done = spawnSync(process.execPath, ["--input-type=module", "-e", reader, LOCK_MODULE],
                         { encoding: "utf8" });
  expect(done.status, done.stderr).toBe(0);
  return done.stdout;
}

describe("each system's way of naming a process", () => {
  it("reads Linux's start from /proc/<pid>/stat, a name with spaces and `)` in it too", () => {
    // In proc(5)'s form, the command's name holding `) (` and spaces.
    const stat = "4242 (a) (b c) S 1 4242 4242 0 -1 4194560 120 0 0 0 0 0 0 0 20 0 1 0 " +
      "987654 2265088 196 18446744073709551615 1 1 0 0 0 0 0 4096 0 0 0 0 17 3 0 0 0 0 0\n";
    expect(systemOf("linux").began(stat)).toBe("987654");
  });

  it("reads macOS's start from ps's lstart in C's form and UTC, to the second", () => {
    // `LC_ALL=C TZ=UTC0 ps -o lstart= -p <pid>`: C's `%c`, its day padded, then ps's column.
    const darwin = systemOf("darwin");
    expect(darwin.began("Wed Dec  9 10:11:12 2026    \n"))
      .toBe(String(Date.UTC(2026, 11, 9, 10, 11, 12) / 1000));
    expect(darwin.began("Tue Feb 29 23:59:59 2028\n"))
      .toBe(String(Date.UTC(2028, 1, 29, 23, 59, 59) / 1000));
    // Another locale's or zone's form is refused loudly, never read as no start.
    expect(() => darwin.began("Mi  9 Dez 10:11:12 2026\n")).toThrow(/not in C's form/);
    expect(() => darwin.began("Wed Dec  9 10:11:12 CET 2026\n")).toThrow(/not in C's form/);
    // So is a date no calendar has, or a weekday not its date's, never rolled over.
    for (const text of ["Wed Dec 32 10:11:12 2026", "Fri Feb 30 10:11:12 2026",
                        "Wed Dec  9 24:11:12 2026", "Thu Dec  9 10:11:12 2026",
                        // A day padded otherwise than `%e` pads it.
                        "Wed Dec 9 10:11:12 2026", "Sat Dec  19 10:11:12 2026"]) {
      expect(() => darwin.began(`${text}\n`), text).toThrow(/not a date in C's form/);
    }
  });

  it("refuses loudly on a system it cannot read, so no lock there fails to lock", () => {
    expect(() => systemOf("win32")).toThrow(/untangle\/device-windows/);
    expect(() => systemOf("freebsd")).toThrow(/takes no lock/);
  });

  it("names a live process by a start fixed for its life, a later one's later, a dead one's " +
     "none, in a boot whose id each process reads the same", async () => {
    const first = await liveChild();
    const began = startOf(first);
    expect(began).toMatch(/^[0-9]+$/);
    expect(alive(first)).toBe(true);
    // Children begun until one names another start (a tick on Linux, a second on macOS): the
    // system's unit of a start has turned since the first began, so a start worked out as now
    // less the time since (`ps -o etime`) would have moved; a recorded one has not.
    let later = await liveChild();
    while (startOf(later) === began) {
      process.kill(later, "SIGKILL");
      later = await liveChild();
    }
    expect(Number(startOf(later))).toBeGreaterThan(Number(began));
    expect(startOf(first)).toBe(began);
    const dead = deadPid();
    expect([alive(dead), startOf(dead)]).toEqual([false, null]);
    expect(bootId()).not.toBe("");
    expect([bootInChild(), bootInChild()]).toEqual([bootId(), bootId()]);
  });

  it("names a live process the same to every reader, whatever its zone and locale", async () => {
    // A holder and a taker in other zones or locales read one start, or the taker would take
    // a live holder's lock over. Linux's `/proc` reads no environment, so this bites on macOS,
    // where `ps` prints the start in the reader's zone and locale.
    const pid = await liveChild();
    const reader = "const { startOf } = await import(process.argv[1]); " +
      "process.stdout.write(String(startOf(Number(process.argv[2]))));";
    const readIn = (env: Record<string, string>): string => {
      const done = spawnSync(process.execPath, ["--input-type=module", "-e", reader,
                                                LOCK_MODULE, String(pid)],
                             { encoding: "utf8", env: { ...process.env, ...env } });
      expect(done.status, done.stderr).toBe(0);
      return done.stdout;
    };
    expect([readIn({ TZ: "America/New_York", LC_ALL: "de_DE.UTF-8" }),
            readIn({ TZ: "Pacific/Kiritimati", LC_ALL: "fr_FR.UTF-8" })])
      .toEqual([startOf(pid), startOf(pid)]);
  });
});

describe("the runner's lock", () => {
  it("is held by its live holder alone, named whole, until it lets go", () => {
    const lock = lockPath();
    expect(tryLock(lock)).toBe(true);
    expect(readFileSync(lock, "utf8")).toBe(holderLine());
    expect(holderLine()).toMatch(new RegExp(`^${process.pid} ${bootId()} [0-9]+$`));
    // Each system's boot id is a UUID (Linux's boot_id, macOS's boot session).
    expect(bootId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(tryLock(lock)).toBe(false);
    // Nothing but the lock beside it: what named it was linked into place, then let go.
    expect(readdirSync(join(lock, ".."))).toEqual(["lock"]);
    unlock(lock);
    expect(tryLock(lock)).toBe(true);
  });

  it("is taken over from a holder that is gone: dead, or of another boot", () => {
    const lock = lockPath();
    writeFileSync(lock, `${String(deadPid())} ${bootId()}`);
    expect(tryLock(lock)).toBe(true);
    writeFileSync(lock, "1 a-boot-before-this-one");  // pid 1: always alive, another boot
    expect(tryLock(lock)).toBe(true);
    // pid 1 of this boot: held, though it is root's and a taker that is not may not signal it.
    writeFileSync(lock, `1 ${bootId()}`);
    expect(tryLock(lock)).toBe(false);
  });

  it("is held by another live process, and taken over once its pid names one begun at " +
     "another time", async () => {
    const lock = lockPath();
    await childHolding(lock);
    expect(tryLock(lock)).toBe(false);
    const [pid, boot, began] = readFileSync(lock, "utf8").split(" ");
    expect(began).toMatch(/^[0-9]+$/);
    writeFileSync(lock, `${pid!} ${boot!} ${String(Number(began) + 1)}`);  // another process's
    expect(tryLock(lock)).toBe(true);
  });

  it("names a process its line names as that very one, gone, or not known, never guessed",
     () => {
    const line = processLine(process.pid);
    const [pid, boot, began] = line.split(" ");
    expect(processNamed(line)).toBe("same");
    expect(processNamed(`${String(deadPid())} ${boot}`)).toBe("gone");
    expect(processNamed(`${pid} a-boot-before-this-one ${began}`)).toBe("gone");
    expect(processNamed(`${pid} ${boot} ${String(Number(began) + 1)}`)).toBe("gone");
    // Its start unread when it was named, or not named at all: not known.
    expect(processNamed(`${pid} ${boot} null`)).toBe("unknown");
    expect(processNamed(`${pid} ${boot}`)).toBe("unknown");
  });

  it("is taken over from a holder whose lock names no boot", () => {
    const lock = lockPath();
    writeFileSync(lock, "1 ");  // pid 1, alive, its boot left empty
    expect(tryLock(lock)).toBe(true);
    writeFileSync(lock, "1");  // no boot named at all
    expect(tryLock(lock)).toBe(true);
  });

  it("is waited for while held, and refused loudly past the wait's bound", async () => {
    const lock = lockPath();
    expect(tryLock(lock)).toBe(true);
    setTimeout(() => unlock(lock), 150);
    const order: string[] = [];
    await withLock(lock, 5_000, () => new Error("held too long"), () => {
      order.push("held");
    });
    expect(order).toEqual(["held"]);
    expect(tryLock(lock)).toBe(true);  // let go after its act
    await expect(withLock(lock, 100, () => new Error("held too long"), () => undefined))
      .rejects.toThrow("held too long");
  });

  it("is taken over by one taker alone, however many race for a gone holder's lock",
     async () => {
    // Takers in processes of their own, each told the round at once (a byte on its stdin),
    // every round a lock of its own whose holder is dead: a taker that read the dead holder
    // never removes the lock another took since. Each taker lives to the end, so a lock it
    // took stays held.
    const TAKERS = 4;
    const ROUNDS = 300;
    const base = lockPath();
    for (let round = 0; round < ROUNDS; round += 1) {
      writeFileSync(`${base}.${round}`, `${String(deadPid())} ${bootId()}`);
    }
    const taker = `
      import { readSync, writeSync } from "node:fs";
      const { tryLock } = await import(process.argv[1]);
      const byte = Buffer.alloc(1);
      for (let round = 0; ; round += 1) {
        let read = 0;
        for (;;) {
          try { read = readSync(0, byte, 0, 1, null); break; }
          catch (error) { if (error.code !== "EAGAIN") { throw error; } }
        }
        if (read === 0) { break; }
        writeSync(1, tryLock(process.argv[2] + "." + round) ? "1" : "0");
      }`;
    const takers = Array.from({ length: TAKERS }, () => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", taker, LOCK_MODULE,
                                             base],
                          { stdio: ["pipe", "pipe", "inherit"] });
      const said = { text: "", child };
      child.stdout.on("data", (data: Buffer) => { said.text += data.toString("utf8"); });
      return said;
    });
    const winners: number[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      for (const each of takers) {
        each.child.stdin.write("x");
      }
      while (takers.some((each) => each.text.length <= round)) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      winners.push(takers.filter((each) => each.text[round] === "1").length);
    }
    await Promise.all(takers.map((each) => new Promise((resolve) => {
      each.child.on("close", resolve);
      each.child.stdin.end();
    })));
    expect(winners.filter((count) => count !== 1)).toEqual([]);
    // No claim is left beside the locks.
    expect(readdirSync(join(base, "..")).filter((name) => name.endsWith(".gone"))).toEqual([]);
  });

  it("is never kept by a taker killed inside its takeover: its claim is let go once stale",
     { tags: ["large"] }, async () => {
    const lock = lockPath();
    writeFileSync(lock, `${String(deadPid())} ${bootId()}`);
    // A taker SIGKILLed just after it made its claim (a second name for the gone lock).
    const taker = `
      import { createRequire, syncBuiltinESMExports } from "node:module";
      const fs = createRequire(import.meta.url)("node:fs");
      const link = fs.linkSync;
      fs.linkSync = (from, to) => {
        link(from, to);
        if (to.endsWith(".gone")) { process.kill(process.pid, "SIGKILL"); }
      };
      syncBuiltinESMExports();
      const { tryLock } = await import(process.argv[1]);
      tryLock(process.argv[2]);`;
    const killed = spawnSync(process.execPath, ["--input-type=module", "-e", taker, LOCK_MODULE,
                                                lock]);
    expect(killed.signal).toBe("SIGKILL");
    expect(readdirSync(join(lock, "..")).filter((name) => name.endsWith(".gone"))).toHaveLength(1);
    expect(tryLock(lock)).toBe(false);  // its claim stands while it may still be taking
    const began = Date.now();
    while (!tryLock(lock)) {
      expect(Date.now() - began).toBeLessThan(15_000);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(readFileSync(lock, "utf8")).toBe(holderLine());
    expect(readdirSync(join(lock, "..")).filter((name) => name.endsWith(".gone"))).toEqual([]);
  });
});
