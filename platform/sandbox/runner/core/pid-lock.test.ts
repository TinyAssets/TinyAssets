/**
 * The runner's one lock (`pid-lock.ts`): held by a live holder of this boot alone; taken
 * over from a holder that is gone (dead, or of another or an unnamed boot), by one taker
 * alone however many race for it; waited for, sleeping, and refused loudly past the wait's bound.
 * Every case here runs on each system the runner runs on (Linux in the root suite, macOS in
 * `platform-desktop-macos.yml` `process-lock`); what only Linux can show is in
 * `pid-lock-boot.test.ts`.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { bootId, holderLine, tryLock, unlock, withLock } from "./pid-lock";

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
async function liveHolder(lock: string): Promise<ChildProcess> {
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
    await liveHolder(lock);
    expect(tryLock(lock)).toBe(false);
    const [pid, boot, began] = readFileSync(lock, "utf8").split(" ");
    expect(began).toMatch(/^[0-9]+$/);
    writeFileSync(lock, `${pid!} ${boot!} ${String(Number(began) + 1)}`);  // another process's
    expect(tryLock(lock)).toBe(true);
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
