/**
 * The memory legs' own workerd (`ci/own-workerd.mjs`): a leg measures only its own child, and
 * leaves none behind. Driven through real processes, with a stand-in child (`node -e`) in
 * workerd's place: a child that exits early fails the leg at once, before it reads another
 * figure; a leg ended by SIGTERM, SIGINT or its own exit leaves no child running.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { PLATFORM } from "../paths";

const OWN = pathToFileURL(join(PLATFORM, "ci", "own-workerd.mjs")).href;
const dirs: string[] = [];
/** Every process a test starts, killed after it whatever the test's outcome. */
const started: number[] = [];

/** A leg: it owns a stand-in child running `child`, then runs `rest`. */
function leg(child: string, rest: string): string {
  const dir = mkdtempSync(join(tmpdir(), "memory-leg-"));
  dirs.push(dir);
  const path = join(dir, "leg.mjs");
  writeFileSync(path, `import { ownWorkerd } from ${JSON.stringify(OWN)};
const own = ownWorkerd(process.execPath, ["-e", ${JSON.stringify(child)}]);
console.log(own.child.pid);
${rest}
`);
  return path;
}

/** Every memory leg, by its path from the platform: each workspace's `memory/*.mjs`. */
function legs(): string[] {
  const found = readdirSync(PLATFORM).filter((ws) => existsSync(join(PLATFORM, ws, "memory")))
    .flatMap((ws) => readdirSync(join(PLATFORM, ws, "memory"))
      .filter((file) => file.endsWith(".mjs")).map((file) => join(ws, "memory", file)));
  expect(found).toEqual(expect.arrayContaining([join("gateway", "memory", "egress.mjs"),
                                                join("owner", "memory", "leg.mjs")]));
  return found;
}

/** Each `const name = (async) (...) => {` helper in `text`, with its braced body. */
function helpersOf(text: string): { name: string; start: number; end: number; body: string }[] {
  const found = [];
  for (const hit of text.matchAll(/const (\w+) = (?:async )?\([^)]*\) => \{/g)) {
    const open = hit.index! + hit[0].length - 1;
    let depth = 0;
    let at = open;
    for (; at < text.length; at++) {
      if (text[at] === "{") {
        depth++;
      } else if (text[at] === "}" && --depth === 0) {
        break;
      }
    }
    found.push({ name: hit[1]!, start: open, end: at, body: text.slice(open, at) });
  }
  return found;
}

/**
 * Whether `pid` is gone: no such process, or a dead one, waiting to be reaped (`Z`) or being
 * reaped (`X`: its reaper has taken it and not yet released it, so it still answers `kill`).
 */
function gone(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return true;
  }
  try {
    return /^[ZX]/.test(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1] ?? "");
  } catch {
    return true;
  }
}

async function goneSoon(pid: number): Promise<boolean> {
  for (let n = 0; n < 40 && !gone(pid); n++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return gone(pid);
}

/** Runs a leg until it prints its child's pid, then sends it `signal`. */
async function signalled(signal: NodeJS.Signals | null) {
  const forever = "setInterval(() => {}, 1000)";
  const run = spawn(process.execPath, [leg(forever, signal === null
    ? "setTimeout(() => {}, 200);" : `${forever};`)], { stdio: ["ignore", "pipe", "pipe"] });
  started.push(run.pid!);
  const pid = await new Promise<number>((resolve) => {
    run.stdout.once("data", (data: Buffer) => resolve(Number(String(data).trim())));
  });
  started.push(pid);
  expect(gone(pid)).toBe(false);
  const exited = new Promise<number | null>((resolve) => run.once("exit", resolve));
  if (signal !== null) {
    run.kill(signal);
  }
  return { status: await exited, pid };
}

afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone, as it should be.
    }
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("a memory leg's own workerd", () => {
  it("fails the leg as soon as its child exits early, before another figure is read", () => {
    // The leg's next step is the child's exit itself, heard after the leg's own handler.
    const done = spawnSync(process.execPath, [leg("process.exit(3)", `
const alive = setInterval(() => {}, 1000);
own.child.once("exit", () => {
  clearInterval(alive);
  console.log("still measuring");
  own.check();
  console.log("measured");
});`)], { encoding: "utf8", timeout: 4000 });
    expect(done.status).toBe(1);
    expect(done.stderr).toContain("exited before the leg was done (code 3");
    // At once: the leg never reached its next step.
    expect(done.stdout).not.toContain("still measuring");
  });

  it("says a child that is not running is not the leg's own", async () => {
    const done = spawnSync(process.execPath, [leg("setInterval(() => {}, 1000)", `
const alive = setInterval(() => {}, 1000);
const exited = new Promise((resolve) => own.child.once("exit", resolve));
own.stop();
await exited;
clearInterval(alive);
try { own.check(); console.log("measured"); } catch (error) { console.log(error.message); }`)],
                           { encoding: "utf8", timeout: 4000 });
    const pid = Number(done.stdout.split("\n")[0]);
    started.push(pid);
    expect(done.status).toBe(0);
    expect(done.stdout).toContain("is not running: what answered is not this leg's own");
    expect(done.stdout).not.toContain("measured");
    expect(await goneSoon(pid)).toBe(true);
  });

  it.each([["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]] as const)(
    "leaves no child behind when the leg gets %s", async (signal, status) => {
      const ended = await signalled(signal);
      expect(ended.status).toBe(status);
      expect(await goneSoon(ended.pid)).toBe(true);
    });

  it("leaves no child behind when the leg ends without stopping it", async () => {
    const ended = await signalled(null);
    expect(ended.status).toBe(0);
    expect(await goneSoon(ended.pid)).toBe(true);
  });

  it("has every request helper of each leg confirm its own workerd after it answers", () => {
    // A helper is a `const name = (async) (...) => {...}` whose body requests a leg port
    // (`fetch(`, or `requested(`: a request with its own host, the egress leg's); each must
    // call `own.check()`. The inspector's polling loop is not one: it runs before the leg has
    // a target, and the check follows it.
    const REQUEST = /(?<![\w.]|function )(?:fetch|requested)\((?!\))/g;
    for (const name of legs()) {
      const text = readFileSync(join(PLATFORM, name), "utf8");
      const helpers = helpersOf(text);
      const requesting = helpers.filter((helper) => helper.body.search(REQUEST) >= 0);
      expect([name, requesting.length]).not.toEqual([name, 0]);
      for (const helper of requesting) {
        // The check confirms what answered, so it follows the awaited request: after the
        // helper's last awaited one, never before it.
        const asked = Math.max(helper.body.lastIndexOf("await fetch("),
                               helper.body.lastIndexOf("await requested("));
        const checked = helper.body.lastIndexOf("own.check()");
        expect([name, helper.name, asked >= 0 && checked > asked])
          .toEqual([name, helper.name, true]);
      }
      // Every other request is the inspector's poll, or inside a helper (`fetch()` with no
      // argument is a Worker's own handler, in the source a leg serves, not a request).
      const outside = [...text.matchAll(REQUEST)].map((hit) => hit.index!)
        .filter((at) => !helpers.some((helper) => at > helper.start && at < helper.end))
        .map((at) => text.slice(at, text.indexOf("\n", at)));
      expect([name, outside.filter((line) => !line.includes("/json/list"))])
        .toEqual([name, []]);
    }
  });

  it("runs workerd itself, so a leg's end leaves no workerd behind (no launcher between)",
     async () => {
    // `workerd/bin/workerd` is a node launcher that starts the binary as its own child: a leg
    // that killed the launcher left the binary serving, orphaned, holding its ports and the
    // leg's output pipe (an `npm test -w owner | tail` waited on it for good).
    const { WORKERD } = await import(OWN) as { WORKERD: string };
    const dir = mkdtempSync(join(tmpdir(), "memory-leg-"));
    dirs.push(dir);
    const config = join(dir, "config.capnp");
    writeFileSync(join(dir, "w.mjs"), "export default { fetch() { return new Response(); } };");
    writeFileSync(config, `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "main", worker = (modules = [ (name = "w.mjs", esModule = embed "w.mjs") ],
                                         compatibilityDate = "2026-10-23")) ],
  sockets = [ (name = "http", address = "127.0.0.1:0", http = (), service = "main") ],
);`);
    const path = join(dir, "leg.mjs");
    writeFileSync(path, `import { ownWorkerd, WORKERD } from ${JSON.stringify(OWN)};
const own = ownWorkerd(WORKERD, ["serve", ${JSON.stringify(config)}]);
console.log(own.child.pid);
setInterval(() => {}, 1000);
`);
    /** Every process serving this test's config, by its executable's name. */
    const serving = () => readdirSync("/proc").filter((pid) => /^\d+$/.test(pid))
      .flatMap((pid) => {
        try {
          return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(config)
            ? [{ pid: Number(pid), workerd: readlinkSync(`/proc/${pid}/exe`) !== process.execPath }]
            : [];
        } catch {
          return [];
        }
      });
    const run = spawn(process.execPath, [path], { stdio: ["ignore", "pipe", "pipe"] });
    started.push(run.pid!);
    const child = await new Promise<number>((resolve) => {
      run.stdout.once("data", (data: Buffer) => resolve(Number(String(data).trim())));
    });
    started.push(child);
    for (let n = 0; n < 100 && !serving().some((each) => each.workerd); n++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const before = serving();
    started.push(...before.map((each) => each.pid));
    expect(before.filter((each) => each.workerd).map((each) => each.pid)).toEqual([child]);
    expect(WORKERD).not.toMatch(/node_modules[/\\]workerd[/\\]bin/);
    run.kill("SIGTERM");
    expect(await new Promise((resolve) => run.once("exit", resolve))).toBe(143);
    for (const each of before) {
      expect([each.pid, await goneSoon(each.pid)]).toEqual([each.pid, true]);
    }
  });

  it("leaves no child behind when the leg crashes", async () => {
    const run = spawn(process.execPath, [leg("setInterval(() => {}, 1000)", `
await new Promise((resolve) => own.child.once("spawn", resolve));
throw new Error("the leg broke");`)], { stdio: ["ignore", "pipe", "pipe"] });
    started.push(run.pid!);
    const pid = await new Promise<number>((resolve) => {
      run.stdout.once("data", (data: Buffer) => resolve(Number(String(data).trim())));
    });
    started.push(pid);
    const status = await new Promise<number | null>((resolve) => run.once("exit", resolve));
    expect(status).toBe(1);
    expect(await goneSoon(pid)).toBe(true);
  });

  it("makes a leg's folder in the run's temp folder, chosen first, which its workerd inherits",
     () => {
    // In memory on Linux unless the leg's caller named one (`temp.ts` `tempFolder`): the folder
    // holds the workerd's storage, and the workerd keeps its SQLite's temp files in `TMPDIR`.
    const dir = mkdtempSync(join(tmpdir(), "memory-leg-"));
    dirs.push(dir);
    const seen = join(dir, "seen");
    const child = `const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(`${seen}.part`)}, require("node:os").tmpdir());
fs.renameSync(${JSON.stringify(`${seen}.part`)}, ${JSON.stringify(seen)});
setInterval(() => {}, 1000);`;
    const path = join(dir, "leg.mjs");
    writeFileSync(path, `import { existsSync, readFileSync, rmSync } from "node:fs";
import { legFolder, ownWorkerd } from ${JSON.stringify(OWN)};
const work = legFolder("memory-leg-");
rmSync(work, { recursive: true });
const own = ownWorkerd(process.execPath, ["-e", ${JSON.stringify(child)}]);
while (!existsSync(${JSON.stringify(seen)})) {
  await new Promise((resolve) => setTimeout(resolve, 20));
}
own.stop();
console.log(JSON.stringify({ work, inherited: readFileSync(${JSON.stringify(seen)}, "utf8") }));
`);
    const unnamed = Object.fromEntries(Object.entries(process.env)
      .filter(([name]) => !["TMPDIR", "TMP", "TEMP"].includes(name)));
    for (const [env, folder] of [[unnamed, "/dev/shm"], [{ ...unnamed, TMPDIR: dir }, dir]]) {
      rmSync(seen, { force: true });
      const done = spawnSync(process.execPath, [path], { encoding: "utf8", timeout: 10_000,
                                                          env: env as NodeJS.ProcessEnv });
      expect(done.status, done.stderr).toBe(0);
      const { work, inherited } = JSON.parse(done.stdout) as { work: string; inherited: string };
      expect([work.startsWith(join(folder as string, "memory-leg-")), inherited])
        .toEqual([true, folder]);
    }
  });

  it("has every leg make its folder with legFolder, none its own in the temp folder", () => {
    for (const name of legs()) {
      const text = readFileSync(join(PLATFORM, name), "utf8");
      expect([name, text.includes("legFolder("), /\btmpdir\(|\bmkdtemp/.test(text)])
        .toEqual([name, true, false]);
    }
  });
});
