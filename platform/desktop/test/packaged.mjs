// The packaged Mac app checked as the package check runs it (`platform-desktop-package.yml`,
// `docs/decisions/untangle-2026-11/desktop-release.md`), once `build/package.mjs` has packaged
// it and `build/sign-app.mjs` has signed it, on the Mac of the system it is built for. Each
// check is a step of its own, which fails alone:
//
//   node desktop/test/packaged.mjs fuses --packaged <dir>       each fuse as `mac.mjs` sets it
//   node desktop/test/packaged.mjs archive --packaged <dir>     `app.asar` holds what is staged
//   node desktop/test/packaged.mjs launch --packaged <dir>      the app opens its window and tray,
//                                     its page's script runs; it refuses any argument, and
//                                     its binary is signed to start by launchd alone
//   node desktop/test/packaged.mjs user-data --packaged <dir>   its lock in the runner's folder
//   node desktop/test/packaged.mjs runtime --packaged <dir>     it carries the pinned Node
//   node desktop/test/packaged.mjs as-node-off --packaged <dir> its binary runs no script
//   node desktop/test/packaged.mjs sealed --kind <kind> --packaged <dir>
//                                     its signature seals the runner, refusing it rewritten
//   node desktop/test/packaged.mjs service --kind <kind> --packaged <dir>
//                                     the protected install's service bundle beside it: its
//                                     daemon, its tool, and its check of a client's signature
//
// The package check runs them on the app signed ad hoc; the release runs `sealed`, `launch`,
// `runtime` and `service` on the app it signs Developer ID, before it is attested
// (`desktop-release-signed.md`, `device-install-macos-signed.md`).
//
// The app's lock is read on a home of its own, new, as is its start as Node. Its window opens
// on the runner's own home, where a hosted runner, new each job, has never run it: a new home
// has no login keychain, so the app's first keychain read (`app/keychain.ts`, before its
// window) would wait on a dialog nobody can answer. Its refusal of arguments is read on a new
// home, since it ends before any keychain read. No check drives the packaged window's page:
// the fuses refuse the Node inspector Playwright's Electron launch needs, and the app refuses
// any argument, remote debugging's among them (`app/arguments.ts`); the app says its page's
// first view instead (`app/window.ts`).
//
// The app is opened as Finder opens it, by Launch Services (`open`), since its binary runs only
// as launchd starts it (`mac.mjs` `LAUNCH_PARENT`) where SIP is on; `launch` reads that
// constraint, and sees any other start refused where it is enforced. So its exit status is
// not read: a refusal is read from what it says as it quits.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  createPackageWithOptions, extractAll, extractFile, getRawHeader, listPackage,
} from "@electron/asar";
import { FuseState, FuseV1Options, getCurrentFuseWire } from "@electron/fuses";

import { checkRunner, digestOf, RUNNER_BUNDLE, runnerAt } from "../app/runner-bundle.ts";
import { refusedStart } from "../app/arguments.ts";
import { stageApp } from "../build/app.mjs";
import { FUSES, PRODUCT, SIGNING } from "../build/mac.mjs";
import { build } from "../build/runner.mjs";
import { NODE_RELEASE } from "../install/runtime.ts";
import {
  clientRequirement, DAEMON_LABEL, entitlementKeys, RUNTIME_ENTITLEMENTS, runtimeOpen, SERVICE,
  SERVICE_TOOL, serviceDaemon, sipHeld, TEAM_ID, teamRequirement,
} from "../install/system.ts";
import { dataFolder } from "../runner/layout.ts";

/** How long the app has to open its window, or to quit: a liveness bound only. */
const BOUND_MS = 60_000;

/** The PATH launchd gives an app opened in Finder, which the app's host replaces. */
const LAUNCHD_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

/** The Node the packaged `app` carries, where its runner's host finds it (`runnerAt`). */
function nodeOf(app) {
  return runnerAt(join(app, "Contents", "Resources", "app.asar")).node;
}

/** Each fuse the app's binary carries is the table's, and the table names no other. */
async function fuses(app) {
  const wire = await getCurrentFuseWire(app);
  const read = Object.fromEntries(Object.entries(wire).filter(([at]) => /^\d+$/.test(at))
    .map(([at, state]) => [FuseV1Options[Number(at)], state === FuseState.ENABLE ? true
      : state === FuseState.DISABLE ? false : FuseState[state]]));
  assert.deepEqual(read, { ...FUSES }, "the app's fuses are not mac.mjs's");
  console.log(read);
}

/**
 * The app's archive holds exactly what `stageApp` stages, the runner's bundle unpacked beside
 * it, and that bundle the bytes `build()` makes of this tree, which pass the app's own check
 * (`checkRunner`) against the SHA-256 the archive holds, where the app looks for both
 * (`runnerAt`).
 */
async function archive(app) {
  const resources = join(app, "Contents", "Resources");
  const staged = mkdtempSync(join(tmpdir(), "ta-staged-"));
  try {
    const { files } = await stageApp({ version: "0", out: staged });
    const asar = join(resources, "app.asar");
    const held = listPackage(asar, { isPack: true }).map((line) => line.split(" : "));
    const named = (path) => path.slice(1).split("\\").join("/");
    const entries = new Set(held.map(([, path]) => named(path)));
    assert.deepEqual(files.filter((file) => !entries.has(file)), [], "staged, not in app.asar");
    const dirs = new Set(files.flatMap((file) => file.split("/").slice(0, -1)
      .map((_, at, parts) => parts.slice(0, at + 1).join("/"))));
    assert.deepEqual([...entries].filter((entry) => !files.includes(entry) && !dirs.has(entry)),
                     [], "in app.asar, not staged");
    assert.deepEqual(held.filter(([how]) => how === "unpack").map(([, path]) => named(path)),
                     [RUNNER_BUNDLE], "unpacked beside app.asar");
    // The app's own check first. Electron's `fs` reads a file in the archive by its path;
    // Node's, here, cannot, so the check is given the archive's copy.
    const at = runnerAt(asar);
    assert.equal(at.bundle, join(resources, "app.asar.unpacked", RUNNER_BUNDLE));
    assert.ok(files.includes(digestOf(RUNNER_BUNDLE)), "the runner's SHA-256 is not staged");
    const sealed = join(staged, "sealed.sha256");
    writeFileSync(sealed, extractFile(asar, relative(asar, at.digest)));
    checkRunner({ bundle: at.bundle, digest: sealed });
    const runner = readFileSync(at.bundle);
    assert.ok(runner.equals((await build("desktop/runner/main.ts")).bytes),
              "the runner's bundle is not this tree's");
    assert.ok(extractFile(asar, RUNNER_BUNDLE).equals(runner));
    console.log(`app.asar holds ${files.length} files as staged`);
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

/** A new home for the app, as on a computer that never ran it. */
function newHome() {
  return mkdtempSync(join(tmpdir(), "ta-home-"));
}

/** The app's own binary, which only launchd may start (`mac.mjs` `LAUNCH_PARENT`). */
function binaryOf(app) {
  return join(realpathSync(app), "Contents", "MacOS", PRODUCT);
}

/**
 * The processes running code from the app at `app`, its own binary's (`main`) and its helper
 * apps', each its pid. A zombie, not yet reaped, is listed by its name alone, so not here.
 */
function inApp(app) {
  const contents = join(realpathSync(app), "Contents");
  const binary = binaryOf(app);
  const listed = spawnSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8" });
  assert.equal(listed.status, 0, `ps failed: ${listed.stderr}`);
  return listed.stdout.split("\n").map((line) => /^\s*(\d+) (.*)$/.exec(line))
    .filter((at) => at !== null && at[2].startsWith(`${contents}/`))
    .map(([, pid, command]) => ({ pid: Number(pid),
                                  main: command === binary || command.startsWith(`${binary} `) }));
}

/**
 * The app at `app` opened as Finder opens it, by Launch Services (`open`), so launchd starts its
 * binary: with `args`, on `home` (a new one, removed at its quit) or, with none, on the
 * runner's own, with `extra` in its env. What it says goes to two files `said.text` reads;
 * `exited` settles once it has quit (`open -W`), and `pid()` finds its process.
 */
function started(app, args, home = null, extra = {}) {
  assert.deepEqual(inApp(app), [], "the app is running before it is opened");
  const logs = mkdtempSync(join(tmpdir(), "ta-said-"));
  const [out, err] = [join(logs, "stdout"), join(logs, "stderr")];
  writeFileSync(out, "");
  writeFileSync(err, "");
  const env = { ...home === null ? {} : { HOME: home }, ...extra };
  const opener = spawn("open", ["-W", "-n", "-a", app, "--stdout", out, "--stderr", err,
                                ...Object.entries(env).flatMap(([name, value]) =>
                                  ["--env", `${name}=${value}`]),
                                "--args", ...args], { stdio: ["ignore", "ignore", "pipe"] });
  let opened = "";
  opener.stderr.on("data", (chunk) => {
    opened += String(chunk);
  });
  // Its last reading is kept once its logs are removed at its end.
  let last = "";
  const said = {
    get text() {
      if (existsSync(logs)) {
        last = `${readFileSync(out, "utf8")}${readFileSync(err, "utf8")}${opened}`;
      }
      return last;
    },
  };
  const exited = new Promise((done) =>
    opener.once("exit", (code, signal) => done({ code, signal })));
  let quitted = false;
  void exited.then(() => {
    quitted = true;
  });
  /** The app's pid once it is seen running, or null if it quit before it was seen. */
  const pid = async () => {
    for (;;) {
      const over = quitted;
      const main = inApp(app).find((each) => each.main);
      if (main !== undefined || over) {
        return main?.pid ?? null;
      }
      await new Promise((done) => setTimeout(done, 100));
    }
  };
  return { app, opener, said, home, logs, exited, pid };
}

/** `promise`, or a failure saying `what` past `BOUND_MS`. */
function bounded(promise, what) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} within ${BOUND_MS} ms`)), BOUND_MS);
  })]).finally(() => clearTimeout(timer));
}

/**
 * Every process of the app at `app` sent SIGKILL, until none is left. A process launchd
 * started leads no group of the check's, so each is found by its code's path. On macOS a
 * zombie not yet reaped refused a signal with EPERM (CI run 48470068681), so it is tried again
 * until it is gone: a process that never goes fails the caller's bound.
 */
async function allGone(app) {
  for (let left = inApp(app); left.length > 0; left = inApp(app)) {
    for (const { pid } of left) {
      try {
        process.kill(pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH" && error.code !== "EPERM") {
          throw error;
        }
      }
    }
    await new Promise((done) => setTimeout(done, 50));
  }
}

/**
 * The app `run` opened ended, its helpers with it, and its home and logs removed: its own
 * quit, or, still running, killed. Its helpers outlive a killed app for a moment, writing in
 * its home, so they are seen gone before the home is removed.
 */
async function ended(run) {
  try {
    await bounded(allGone(run.app), "the app's processes did not end");
    if (run.opener.exitCode === null && run.opener.signalCode === null) {
      run.opener.kill("SIGKILL");
    }
  } finally {
    // Read once more, so what it said last is kept.
    assert.equal(typeof run.said.text, "string");
    if (run.home !== null) {
      rmSync(run.home, { recursive: true, force: true });
    }
    rmSync(run.logs, { recursive: true, force: true });
  }
}

/**
 * The app quit by `by` (SIGTERM, as a log-out quits it), then `ended`. One still running past
 * the bound is killed, so no check leaves it behind, and fails.
 */
async function quit(run, by) {
  try {
    const pid = await bounded(run.pid(), "the app was not seen running");
    assert.notEqual(pid, null, `the app quit before its ${by}: ${run.said.text}`);
    process.kill(pid, by);
    await bounded(run.exited, `the app did not quit at its ${by}`);
  } finally {
    await ended(run);
  }
}

/**
 * `check` on `run`, then the app quit by `by`: the first failure is the one thrown, after what
 * the app itself said, so a failure to quit never hides the check's own.
 */
async function checked(run, check, by = "SIGTERM") {
  let failure = null;
  try {
    await check();
  } catch (error) {
    failure = error;
  }
  try {
    await quit(run, by);
  } catch (error) {
    failure ??= error;
  }
  if (failure !== null) {
    console.error(`the app said:\n${run.said.text}`);
    throw failure;
  }
}

/**
 * The app opened on a new home with `args` (and `extra` in its env) refuses them
 * (`app/arguments.ts`): it says why, which it says only as it exits, and quits with no window.
 * What it said.
 */
async function refused(app, args, extra = {}) {
  const run = started(app, args, newHome(), extra);
  try {
    await bounded(run.exited, `the app given ${JSON.stringify(args)} did not quit`);
    const said = run.said.text;
    assert.ok(said.includes(refusedStart(true, args)),
              `the app did not say why it does not start: ${said}`);
    assert.doesNotMatch(said, /the icon in the menu bar or tray is made/);
    console.log(`given ${JSON.stringify(args)}, it quits: ${said.trim()}`);
    return said;
  } finally {
    await ended(run);
  }
}

/** The first match of `pattern` in what the app `run` says before it quits, as `what`. */
function heard(run, pattern, what) {
  let quitted = false;
  void run.exited.then(() => {
    quitted = true;
  });
  return bounded((async () => {
    for (;;) {
      // Read after `quitted` is taken, so what it said last is read before it is called quit.
      const ended = quitted;
      const at = run.said.text.match(pattern);
      if (at !== null) {
        return at;
      }
      if (ended) {
        throw new Error(`the app quit before ${what}: ${run.said.text}`);
      }
      await new Promise((done) => setTimeout(done, 250));
    }
  })(), `the app said nothing of ${what}`);
}

/**
 * The app's binary started by a process of the user's, not launchd, as another program would
 * start it as its own child: plainly, or as a utility process of another Electron
 * (`--type=utility`), which would run a script that program hands it and never reach the app's
 * own code (`device-install-macos-signed.md` §8). Its signature carries the launch constraint
 * (`mac.mjs` `LAUNCH_PARENT`), read from the binary itself (`signatureSlots`). With System
 * Integrity Protection on, the kernel enforces it: either start is killed at its start
 * (SIGKILL), or never starts, saying nothing. Without it, macOS enforces no launch constraint
 * (hosted Macs run with SIP off), so the refusal is not seen here and the check says so: that
 * is the founder's first signed install's to see (the log's Owed). A binary that does run,
 * and fails this, is started on a new home and its processes are ended after.
 */
async function unlaunched(app) {
  const binary = binaryOf(app);
  const slots = signatureSlots(readFileSync(binary));
  const parent = slots.get(LAUNCH_CONSTRAINT_PARENT);
  assert.ok(parent !== undefined && parent.readUInt32BE(0) === LAUNCH_CONSTRAINT_MAGIC
              && parent.includes("is-init-proc"),
            `the binary's signature holds no parent constraint is-init-proc: its slots are ${
              [...slots.keys()].join(", ")}`);
  console.log("its signature constrains its parent to launchd (is-init-proc)");
  const sip = spawnSync("csrutil", ["status"], { encoding: "utf8" });
  assert.equal(sip.status, 0, `csrutil status failed: ${sip.stderr}`);
  if (!sipHeld(sip.stdout)) {
    console.log(`not seen refused: ${sip.stdout.trim()}, and macOS enforces no launch ` +
                "constraint without System Integrity Protection");
    return;
  }
  const home = newHome();
  try {
    for (const args of [[], ["--type=utility", "--utility-sub-type=node.mojom.NodeService"]]) {
      const child = spawn(binary, args, { env: { ...process.env, HOME: home },
                                          stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      for (const stream of [child.stdout, child.stderr]) {
        stream.on("data", (chunk) => {
          said += String(chunk);
        });
      }
      const end = await bounded(new Promise((done) => {
        child.once("error", (error) => done({ error }));
        child.once("close", (code, signal) => done({ code, signal }));
      }), `the binary started by this check with ${JSON.stringify(args)} ran on`);
      const what = `${end.signal ?? end.error?.code ?? `exit ${end.code}`} ${said}`.trim();
      console.log(`the binary started by this check with ${JSON.stringify(args)}: ${what}`);
      assert.ok(end.error !== undefined || end.signal === "SIGKILL",
                `the binary ran, started by a process not launchd: ${what}`);
      assert.equal(said, "", "the binary said something, so it ran");
    }
  } finally {
    await bounded(allGone(app), "the app's processes did not end");
    rmSync(home, { recursive: true, force: true });
  }
}

/** The code signature's slot of the launch constraint on a binary's parent (xnu `cs_blobs.h`). */
const LAUNCH_CONSTRAINT_PARENT = 9;
/** The magic of a launch constraint's blob (`CSMAGIC_EMBEDDED_LAUNCH_CONSTRAINT`). */
const LAUNCH_CONSTRAINT_MAGIC = 0xfade8181;

/**
 * The blobs of a thin 64-bit Mach-O's embedded code signature (`LC_CODE_SIGNATURE`'s super
 * blob), by their slot: each its bytes, from its magic.
 */
function signatureSlots(macho) {
  assert.equal(macho.readUInt32LE(0), 0xfeedfacf, "the binary is not a thin 64-bit Mach-O");
  const commands = macho.readUInt32LE(16);
  let at = 32;
  for (let left = commands; left > 0; left -= 1) {
    if (macho.readUInt32LE(at) === 0x1d) {
      const signature = macho.subarray(macho.readUInt32LE(at + 8),
                                       macho.readUInt32LE(at + 8) + macho.readUInt32LE(at + 12));
      assert.equal(signature.readUInt32BE(0), 0xfade0cc0, "its signature is no super blob");
      return new Map(Array.from({ length: signature.readUInt32BE(8) }, (_, index) => {
        const slot = signature.readUInt32BE(12 + index * 8);
        const offset = signature.readUInt32BE(16 + index * 8);
        return [slot, signature.subarray(offset, offset + signature.readUInt32BE(offset + 4))];
      }));
    }
    at += macho.readUInt32LE(at + 4);
  }
  assert.fail("the binary has no code signature");
}

/**
 * The app's binary runs only as launchd starts it (`unlaunched`), and the app takes no argument
 * of a caller's (`app/arguments.ts`): given a Chromium switch that would start its renderer
 * through a caller's program, it says why and quits with no window. Given none, it opens its
 * window on its own page (`app://page/index.html`, from `app.asar`), whose script, through the
 * preload, asks for its first view, the signed-out one, which the app says (`window.ts`); it
 * makes its icon in the menu bar from the staged image and says so; then it quits.
 */
async function launch(app) {
  await unlaunched(app);
  await refused(app, ["--renderer-cmd-prefix=/usr/bin/env"]);

  const run = started(app, []);
  await checked(run, async () => {
    const [, view] = await heard(run, /the window's page asked for its first view: (\S+)/,
                                 "its page's first view");
    assert.equal(view, "signed-out", "the page's first view");
    // Its icon in the menu bar, a real `Tray` made from the staged image (`lifecycle.ts`,
    // `build/app.mjs`): an image not found there, or empty, is said in the log instead.
    const [, tray] = await heard(run, /the icon in the menu bar or tray is made, from (\S+)/,
                                 "its icon in the menu bar");
    assert.match(tray, /\/Contents\/Resources\/app\.asar\/app\/tray\/trayTemplate\.png$/);
    console.log(`its page shows its first view, ${view}; its icon in the menu bar is made, ` +
                `from ${tray}`);
  });
}

/**
 * The first instance lock (Chromium's `SingletonLock`) the app `run` makes under its home,
 * looked for in the whole home, so a lock anywhere in it is named, not missed; refused if the
 * app exits first, or past the bound.
 */
async function lockMade(run) {
  let looking = true;
  const lookedFor = new Promise((found, failed) => {
    const look = () => {
      const at = readdirSync(run.home, { recursive: true })
        .find((name) => basename(String(name)) === "SingletonLock");
      if (at !== undefined) {
        found(join(run.home, String(at)));
      } else if (looking) {
        setTimeout(look, 250);
      }
    };
    look();
    run.exited.then(() => failed(new Error(
      `the app quit before it made its lock: ${run.said.text}`)));
  });
  return await bounded(lookedFor, `the app made no SingletonLock under ${run.home}`)
    .finally(() => {
      looking = false;
    });
}

/**
 * The app's instance lock (Chromium's `SingletonLock`, in `userData`) is in the runner's data
 * folder (`runner/layout.ts`), in its `app/` (`app/main.ts`): read from the first lock the app
 * makes under a new home.
 */
async function userData(app) {
  const home = newHome();
  const run = started(app, [], home);
  await checked(run, async () => {
    const lock = await lockMade(run);
    // The lock is a link to the process holding it, so it is compared by its path.
    assert.equal(lock, join(dataFolder("darwin", {}, home), "app", "SingletonLock"),
                 "the app's lock is not in its runner's folder");
    console.log(`the app's lock: ${lock}`);
    // Killed: on a new home there is no login keychain, and the app's keychain read, just
    // after its lock, can wait on a dialog nobody answers, past its SIGTERM. Its quit is
    // `launch`'s to check.
  }, "SIGKILL");
}

/**
 * The app carries the release's pinned Node where its runner's host finds it, which says its
 * version, signed with the hardened runtime and exactly the protected install's runtime's
 * entitlements (`mac.mjs` `OWN_ENTITLEMENTS`), never the app's.
 */
async function runtime(app) {
  const at = nodeOf(app);
  const version = spawnSync(at, ["--version"], { encoding: "utf8", env: { PATH: LAUNCHD_PATH } });
  assert.equal(version.stdout.trim(), NODE_RELEASE.version,
               `the app's Node says ${version.stdout}${version.stderr}`);
  const display = spawnSync("codesign", ["--display", "--verbose=1", at], { encoding: "utf8" });
  const entitlements = spawnSync("codesign", ["--display", "--entitlements", "-", "--xml", at],
                                 { encoding: "utf8" });
  assert.equal(runtimeOpen(display.stderr, entitlements.stdout), null);
  assert.deepEqual(entitlementKeys(entitlements.stdout).sort(), [...RUNTIME_ENTITLEMENTS].sort(),
                   "the app's Node is not signed with the runtime's entitlements alone");
  console.log(`${at}: ${NODE_RELEASE.version}, ${display.stderr.match(/flags=\S+/)?.[0]}, ${
    entitlementKeys(entitlements.stdout).join(", ")}`);
}

/**
 * The app's binary started as Node (`ELECTRON_RUN_AS_NODE=1`, a script by `-e`) runs no script
 * (the `RunAsNode` fuse off): it starts as the app, whose own code refuses the arguments
 * (`refused`), and the script's mark never shows. The script makes its mark only when it runs,
 * from two halves, so the refusal, which says the arguments it was given, never shows it.
 */
async function asNodeOff(app) {
  const halves = ["the app's binary", "ran this as Node"];
  const script = `console.log(${JSON.stringify(halves)}.join(" "))`;
  assert.ok(!script.includes(halves.join(" ")), "the script holds its own mark");
  const said = await refused(app, ["-e", script], { ELECTRON_RUN_AS_NODE: "1" });
  assert.ok(!said.includes(halves.join(" ")), "the app's binary ran a script as Node");
  console.log("started as the app, which refused the script's arguments, no script run");
}

/** The SHA-256 of an archive's header, as Electron's integrity check reads it from `Info.plist`. */
function headerHash(asar) {
  return createHash("sha256").update(getRawHeader(asar).headerString).digest("hex");
}

/** `app`'s `Info.plist` as JSON (`plutil`), or written back from it when `data` is given. */
function infoPlist(app, data) {
  const path = join(app, "Contents", "Info.plist");
  if (data === undefined) {
    const read = spawnSync("plutil", ["-convert", "json", "-o", "-", path], { encoding: "utf8" });
    assert.equal(read.status, 0, `plutil could not read ${path}: ${read.stderr}`);
    return JSON.parse(read.stdout);
  }
  const json = `${path}.json`;
  writeFileSync(json, JSON.stringify(data));
  const written = spawnSync("plutil", ["-convert", "xml1", "-o", path, json], { encoding: "utf8" });
  rmSync(json);
  assert.equal(written.status, 0, `plutil could not write ${path}: ${written.stderr}`);
  return data;
}

/**
 * What macOS's checks say of the app at `path`: whether its signature holds, sealed resources and
 * all (`codesign --verify --deep --strict`), and whether Gatekeeper accepts it as the kind says
 * (`spctl --assess`, its source read: an assessment turned off accepts anything, as no kind).
 */
function judged(path, signing) {
  const verified = spawnSync("codesign", ["--verify", "--deep", "--strict", path],
                             { encoding: "utf8" });
  const assessed = spawnSync("spctl", ["--assess", "--type", "execute", "--verbose=4", path],
                             { encoding: "utf8" });
  return { sealed: verified.status === 0,
           accepted: assessed.status === 0 && signing.assessed !== null
             && signing.assessed.test(assessed.stderr),
           said: `${verified.stderr.trim()} / ${assessed.stderr.trim()}` };
}

/**
 * The app's signature, of the kind it was signed as, seals the runner it starts: the app as
 * signed holds, and Gatekeeper accepts it as its kind says; a copy with the runner's bundle
 * swapped (a writer between `runner-host.ts`'s check and the fork), and a copy with `app.asar`
 * rebuilt around a swapped bundle, its staged SHA-256 and `Info.plist`'s integrity hash made to
 * match (which the app's own checks then pass), are each refused by both. Signed ad hoc (the
 * PR check), no assessment counts as accepted, so only `codesign`'s refusal is shown; the
 * Gatekeeper half is shown on the Developer ID app alone (the release's `check-app`). The
 * rewrite is the one Electron's integrity reads: the hash is checked first against the app's
 * own. Whether
 * macOS refuses such a write, or the launch it makes, is the founder's Mac's to show
 * (`desktop-release-signed.md`, Owed): a runner may hold Full Disk Access, which lets it.
 */
async function sealed(app, { kind }) {
  assert.ok(Object.hasOwn(SIGNING, kind), `no signature is of the kind ${JSON.stringify(kind)}`);
  const signing = SIGNING[kind];
  const asar = join(app, "Contents", "Resources", "app.asar");
  const integrity = infoPlist(app).ElectronAsarIntegrity?.["Resources/app.asar"];
  assert.deepEqual(integrity, { algorithm: "SHA256", hash: headerHash(asar) },
                   "Info.plist's integrity is not the archive header's SHA-256");
  const signed = judged(app, signing);
  console.log(`as signed: ${signed.said}`);
  assert.ok(signed.sealed, "the app's signature does not hold");
  assert.equal(signed.accepted, signing.assessed !== null,
               `Gatekeeper's assessment is not a ${kind} signature's`);
  const work = mkdtempSync(join(tmpdir(), "ta-sealed-"));
  try {
    const runner = readFileSync(runnerAt(asar).bundle);
    const swapped = Buffer.concat([runner, Buffer.from("\n// rewritten after signing\n")]);
    /** A copy of the app in `work`, by `ditto`, which keeps its signature, and its archive. */
    const copied = (name) => {
      const copy = join(work, name, `${PRODUCT}.app`);
      assert.equal(spawnSync("ditto", [app, copy]).status, 0, "ditto could not copy the app");
      return { copy, asar: join(copy, "Contents", "Resources", "app.asar") };
    };
    const bundleOnly = copied("bundle");
    writeFileSync(runnerAt(bundleOnly.asar).bundle, swapped);
    const rebuilt = copied("archive");
    const tree = join(work, "tree");
    extractAll(rebuilt.asar, tree);
    writeFileSync(join(tree, RUNNER_BUNDLE), swapped);
    writeFileSync(join(tree, digestOf(RUNNER_BUNDLE)),
                  `${createHash("sha256").update(swapped).digest("hex")}\n`);
    rmSync(rebuilt.asar);
    rmSync(`${rebuilt.asar}.unpacked`, { recursive: true });
    await createPackageWithOptions(tree, rebuilt.asar, { unpack: `**/${RUNNER_BUNDLE}` });
    const plist = infoPlist(rebuilt.copy);
    plist.ElectronAsarIntegrity["Resources/app.asar"].hash = headerHash(rebuilt.asar);
    infoPlist(rebuilt.copy, plist);
    // The rewrite passes the app's own check of its runner: only the signature is left.
    const sealedCopy = join(work, "sealed.sha256");
    writeFileSync(sealedCopy, extractFile(rebuilt.asar, digestOf(RUNNER_BUNDLE)));
    checkRunner({ ...runnerAt(rebuilt.asar), digest: sealedCopy });
    for (const [what, { copy }] of [["its runner swapped", bundleOnly],
                                    ["app.asar, its SHA-256 and Info.plist rewritten", rebuilt]]) {
      const judgedCopy = judged(copy, signing);
      console.log(`${what}: ${judgedCopy.said}`);
      assert.deepEqual([judgedCopy.sealed, judgedCopy.accepted], [false, false],
                       `the app with ${what} is not refused`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The Team ID `codesign` says `path` is signed by, or null (ad hoc, or none). */
function teamOf(path) {
  const shown = spawnSync("codesign", ["--display", "--verbose=2", path], { encoding: "utf8" });
  const team = /^TeamIdentifier=(.*)$/m.exec(shown.stderr)?.[1]?.trim() ?? "";
  return TEAM_ID.test(team) ? team : null;
}

/** Whether `path`'s signature holds strictly and satisfies `requirement`: `codesign`'s words. */
function satisfies(path, requirement) {
  const done = spawnSync("codesign", ["--verify", "--strict", "--test-requirement",
                                      `=${requirement}`, path], { encoding: "utf8" });
  return { ok: done.status === 0, said: done.stderr.trim() };
}

/**
 * The service tool's `peer` on a connection whose client is `client` (a Node) at a socket in
 * `work`, under `requirement`: its exit status and what it said. The client stays connected
 * until the check is done, since a peer's code is read from its live process.
 */
async function peerOf(tool, client, requirement, work) {
  const path = join(work, `peer-${Date.now()}-${Math.random().toString(16).slice(2)}.sock`);
  const server = createServer();
  await new Promise((done) => server.listen(path, done));
  const accepted = new Promise((done) => server.once("connection", done));
  const connected = spawn(client, ["-e", `require("node:net").connect(${JSON.stringify(path)});` +
                                         "setTimeout(() => undefined, 60000);"],
                          { stdio: "ignore", env: { PATH: LAUNCHD_PATH } });
  try {
    const socket = await bounded(accepted, `${client} to connect`);
    const checked = spawn(tool, ["peer", requirement],
                          { stdio: ["ignore", "pipe", "pipe", socket] });
    let said = "";
    checked.stdout.setEncoding("utf8").on("data", (chunk) => { said += chunk; });
    checked.stderr.setEncoding("utf8").on("data", (chunk) => { said += chunk; });
    const status = await bounded(new Promise((done) => checked.once("close", done)),
                                 "the peer check");
    socket.destroy();
    return { status, said: said.trim() };
  } finally {
    connected.kill("SIGKILL");
    server.close();
  }
}

/**
 * The daemon registered from the bundle by its tool, as this runner's user: `SMAppService`
 * says it awaits an administrator's approval (or is enabled), so it found the daemon's plist
 * in the bundle. Before it, the tool's `status` answers for a daemon never registered
 * (`not-found` or `not-registered`, which macOS does not keep apart for it). It stays
 * registered, since the tool has no verb that unregisters (`build/service.m`): a hosted Mac is
 * new each job, and on a Mac of one's own it is removed in System Settings, Login Items.
 */
function registered(tool) {
  const said = (verb) => {
    const done = spawnSync(tool, [verb], { encoding: "utf8" });
    return { status: done.status, out: done.stdout.trim(), err: done.stderr.trim() };
  };
  const before = said("status");
  assert.ok(before.status === 0 && ["not-found", "not-registered"].includes(before.out),
            `the service tool's status before it registers: ${JSON.stringify(before)}`);
  const register = said("register");
  console.log(`register: ${JSON.stringify(register)}`);
  assert.ok((register.status === 2 && register.out === "requires-approval")
            || (register.status === 0 && register.out === "enabled"),
            `the daemon was not registered from the bundle: ${JSON.stringify(register)}`);
  const after = said("status");
  assert.equal(after.out, register.out, `its status after: ${JSON.stringify(after)}`);
}

/**
 * The protected install's service bundle, packaged beside the app (`device-install-macos-
 * signed.md`): its signature holds, nested code and all; its daemon's plist is `serviceDaemon`'s,
 * where `SMAppService` finds it, which its tool shows by registering it (`registered`); its
 * tool runs as the daemon only as root from the install's root; and its `peer` takes a client
 * only as the requirement says: Node's own
 * Developer ID release (this check's Node) under Node's Team ID, never under another team, an
 * ad-hoc copy of it never under Node's, and no descriptor that is not a socket. Developer ID's
 * (the release's `check-app`): the app and the bundle are each the release's team's, the app
 * as the helper requires its client (`clientRequirement`), the bundle with its id, and
 * Gatekeeper assesses the bundle as notarized.
 */
async function service(app, { kind }) {
  assert.ok(Object.hasOwn(SIGNING, kind), `no signature is of the kind ${JSON.stringify(kind)}`);
  const bundle = join(dirname(app), SERVICE.bundle);
  const tool = join(bundle, SERVICE_TOOL);
  const verified = spawnSync("codesign", ["--verify", "--deep", "--strict", bundle],
                             { encoding: "utf8" });
  assert.equal(verified.status, 0, `the service bundle's signature does not hold: ${
    verified.stderr}`);
  const plist = join(bundle, "Contents", "Library", "LaunchDaemons", `${DAEMON_LABEL}.plist`);
  assert.equal(readFileSync(plist, "utf8"), serviceDaemon(), "the daemon's plist is not ours");
  const lint = spawnSync("plutil", ["-lint", plist], { encoding: "utf8" });
  assert.equal(lint.status, 0, `the daemon's plist is not a plist: ${lint.stdout}`);
  const daemon = spawnSync(tool, ["daemon"], { encoding: "utf8" });
  assert.equal(daemon.status, 1, "the service tool ran as the daemon from a copy, as a user");
  assert.match(daemon.stderr, /the daemon runs as root from .* alone/);
  console.log(`${bundle}: signed, its daemon's plist ours, \`daemon\` refused from a copy`);

  const node = process.execPath;
  const team = teamOf(node);
  assert.ok(team !== null, `${node} is not Developer ID-signed, so no client here is`);
  const work = mkdtempSync(join(tmpdir(), "ta-service-"));
  try {
    const copy = join(work, "node");
    copyFileSync(node, copy);
    const resigned = spawnSync("codesign", ["--sign", "-", "--force", copy], { encoding: "utf8" });
    assert.equal(resigned.status, 0, `the copy of Node was not signed ad hoc: ${resigned.stderr}`);
    const other = team === "ABCDE12345" ? "ZYXWV98765" : "ABCDE12345";
    for (const [client, requirement, ok, what] of [
      [node, teamRequirement(team), true, `Node's own release under its team (${team})`],
      [node, teamRequirement(team, "node"), true, "Node's own release by its id too"],
      [node, teamRequirement(other), false, "Node's own release under another team"],
      [copy, teamRequirement(team), false, "an ad-hoc copy of Node under Node's team"],
    ]) {
      const checked = await peerOf(tool, client, requirement, work);
      console.log(`${what}: ${checked.status} ${checked.said}`);
      assert.equal(checked.status === 0, ok, `the peer check of ${what}: ${checked.said}`);
    }
    const unsocketed = spawnSync(tool, ["peer", teamRequirement(team)],
                                 { stdio: ["ignore", "pipe", "pipe", "ignore"],
                                   encoding: "utf8" });
    assert.equal(unsocketed.status, 1, "the peer check took a descriptor that is no socket");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  registered(tool);

  if (kind === "developer-id") {
    const signed = teamOf(app);
    assert.ok(signed !== null, "the Developer ID app names no Team ID");
    for (const [path, requirement] of [[app, clientRequirement(signed)],
                                       [bundle, teamRequirement(signed, SERVICE.id)]]) {
      const held = satisfies(path, requirement);
      assert.ok(held.ok, `${path} is not ${requirement}: ${held.said}`);
    }
    const assessed = spawnSync("spctl", ["--assess", "--type", "execute", "--verbose=4", bundle],
                               { encoding: "utf8" });
    assert.ok(assessed.status === 0 && SIGNING[kind].assessed.test(assessed.stderr),
              `Gatekeeper does not assess the service bundle as notarized: ${assessed.stderr}`);
    console.log(`the app and the service bundle are team ${signed}'s, the bundle notarized`);
  }
}

const CHECKS = Object.freeze({ fuses, archive, launch, "user-data": userData, runtime,
                               "as-node-off": asNodeOff, sealed, service });

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [check, ...args] = process.argv.slice(2);
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  if (!Object.hasOwn(CHECKS, check) || flag("--packaged") === undefined) {
    console.error(`usage: packaged.mjs ${Object.keys(CHECKS).join("|")} [--kind <kind>] ` +
                  "--packaged <dir>");
    process.exit(2);
  }
  await CHECKS[check](join(resolve(flag("--packaged")), `${PRODUCT}.app`),
                      { kind: flag("--kind") });
}
