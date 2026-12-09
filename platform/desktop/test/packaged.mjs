// The packaged Mac app checked as the package check runs it (`platform-desktop-package.yml`,
// `docs/decisions/untangle-2026-11/desktop-release.md`), once `build/package.mjs` has packaged
// it and `build/sign-app.mjs` has signed it, on the Mac of the system it is built for. Each
// check is a step of its own, which fails alone:
//
//   node desktop/test/packaged.mjs fuses --packaged <dir>       each fuse as `mac.mjs` sets it
//   node desktop/test/packaged.mjs archive --packaged <dir>     `app.asar` holds what is staged
//   node desktop/test/packaged.mjs launch --packaged <dir>      the app opens its window
//   node desktop/test/packaged.mjs user-data --packaged <dir>   its lock in the runner's folder
//   node desktop/test/packaged.mjs runtime --packaged <dir>     it carries the pinned Node
//   node desktop/test/packaged.mjs as-node-off --packaged <dir> its binary runs no script
//   node desktop/test/packaged.mjs engines --packaged <dir>     Node's engines run on its Node
//
// The app's lock is read on a home of its own, new, as is its start as Node. Its window opens
// on the runner's own home, where a hosted runner, new each job, has never run it: a new home
// has no login keychain, so the app's first keychain read (`app/keychain.ts`, before its
// window) would wait on a dialog nobody can answer. Its window is read over Chromium's remote
// debugging (`--remote-debugging-port`): the fuses refuse the Node inspector Playwright's
// Electron launch needs.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { extractFile, listPackage } from "@electron/asar";
import { FuseState, FuseV1Options, getCurrentFuseWire } from "@electron/fuses";
import { chromium } from "playwright";

import { sha256Hex } from "../../contract/src/digest.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";
import { checkRunner, digestOf, RUNNER_BUNDLE, runnerAt } from "../app/runner-bundle.ts";
import { stageApp } from "../build/app.mjs";
import { FUSES, PRODUCT } from "../build/mac.mjs";
import { build } from "../build/runner.mjs";
import { runnerPath } from "../install/env.ts";
import { NODE_RELEASE } from "../install/runtime.ts";
import { entitlementKeys, RUNTIME_ENTITLEMENTS, runtimeOpen } from "../install/system.ts";
import { dataFolder } from "../runner/layout.ts";

/** How long the app has to open its window, or to quit: a liveness bound only. */
const BOUND_MS = 60_000;

/** The engines' records and their locks, by id. */
const SOURCES = join(import.meta.dirname, "..", "..", "sources");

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

/**
 * The app at `app` started with `args`, on `home` (a new one, removed at its quit) or, with
 * none, on the runner's own: the process, its output, its home.
 */
function started(app, args, home = null, extra = {}) {
  const env = { ...process.env, ...home === null ? {} : { HOME: home }, ...extra };
  const child = spawn(join(app, "Contents", "MacOS", PRODUCT), args,
                      { env, stdio: ["ignore", "pipe", "pipe"] });
  const said = { text: "" };
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      said.text += String(chunk);
    });
  }
  const exited = new Promise((done) =>
    child.once("exit", (code, signal) => done({ code, signal })));
  return { child, said, home, exited };
}

/** `promise`, or a failure saying `what` past `BOUND_MS`. */
function bounded(promise, what) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} within ${BOUND_MS} ms`)), BOUND_MS);
  })]).finally(() => clearTimeout(timer));
}

/**
 * The app quit by `by` (SIGTERM, as a log-out quits it), and its home removed. One still
 * running past the bound is killed, so no check leaves it behind, and fails.
 */
async function quit(run, by) {
  run.child.kill(by);
  try {
    const { code, signal } = await bounded(run.exited, `the app did not quit at its ${by}`);
    assert.ok(code === 0 || signal === by, `the app quit with ${code ?? signal}`);
  } finally {
    if (run.child.exitCode === null && run.child.signalCode === null) {
      run.child.kill("SIGKILL");
    }
    if (run.home !== null) {
      rmSync(run.home, { recursive: true, force: true });
    }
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
 * The app opens its window on its own page (`app://page/index.html`, from `app.asar`), which
 * shows the signed-out view, its page having logged no error, then quits.
 */
async function launch(app) {
  const run = started(app, ["--remote-debugging-port=0"]);
  await checked(run, async () => {
    const endpoint = await bounded(new Promise((found, failed) => {
      const look = () => {
        const at = run.said.text.match(/DevTools listening on (ws:\/\/\S+)/);
        if (at !== null) {
          found(at[1]);
        }
      };
      run.child.stdout.on("data", look);
      run.child.stderr.on("data", look);
      run.exited.then(({ code, signal }) =>
        failed(new Error(`the app exited (${code ?? signal}) before it listened: ${
          run.said.text}`)));
    }), "the app did not listen for its debugger");
    const browser = await chromium.connectOverCDP(endpoint);
    try {
      const page = await bounded((async () => {
        const context = browser.contexts()[0];
        return context.pages().find((each) => each.url().startsWith("app:"))
          ?? await context.waitForEvent("page");
      })(), "the app opened no window");
      assert.equal(page.url(), "app://page/index.html");
      // A session of its own is sent what the page logged before it attached.
      const errors = [];
      const session = await page.context().newCDPSession(page);
      session.on("Runtime.consoleAPICalled", (event) => {
        if (event.type === "error" || event.type === "assert") {
          errors.push(event.args.map((arg) => arg.value ?? arg.description).join(" "));
        }
      });
      session.on("Runtime.exceptionThrown", (event) =>
        errors.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text));
      session.on("Log.entryAdded", ({ entry }) => {
        if (entry.level === "error") {
          errors.push(`${entry.source}: ${entry.text} ${entry.url ?? ""}`);
        }
      });
      await session.send("Runtime.enable");
      await session.send("Log.enable");
      await page.getByText("Sign in to use TinyAssets on this computer.")
        .waitFor({ timeout: BOUND_MS });
      assert.deepEqual(errors, [], "the page logged an error");
      console.log(`${page.url()} shows: ${await page.locator("main").innerText()}`);
    } finally {
      await browser.close();
    }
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
    run.exited.then(({ code, signal }) => failed(new Error(
      `the app exited (${code ?? signal}) before it made its lock: ${run.said.text}`)));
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
 * (the `RunAsNode` fuse off): it starts as the app, which takes its lock under a new home, and
 * the script's mark never shows.
 */
async function asNodeOff(app) {
  const mark = "the app's binary ran this as Node";
  const run = started(app, ["-e", `console.log(${JSON.stringify(mark)})`], newHome(),
                      { ELECTRON_RUN_AS_NODE: "1" });
  await checked(run, async () => {
    const lock = await lockMade(run);
    assert.ok(!run.said.text.includes(mark), "the app's binary ran a script as Node");
    console.log(`started as the app, its lock at ${lock}, no script run`);
    // Killed, as `userData`'s: a new home has no login keychain.
  }, "SIGKILL");
}

/** The first `bytes` bytes of the file at `path`, as text. */
function head(path, bytes = 64) {
  const fd = openSync(path, "r");
  try {
    const read = Buffer.alloc(bytes);
    return read.subarray(0, readSync(fd, read, 0, bytes, 0)).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/**
 * Each engine whose CLI starts by `#!/usr/bin/env node` runs on the app's Node from an app
 * opened in Finder: installed from its record's lock (by npm, scripts off), its `verify_argv`
 * run on launchd's PATH as the app's host replaces it for its runner (`runnerPath`), and says
 * its record's version. Claude Code's CLI is native: its bin, the stub its install script
 * replaces, starts by no Node, and is passed over.
 */
async function engines(app) {
  const at = nodeOf(app);
  const work = mkdtempSync(join(tmpdir(), "ta-engines-"));
  try {
    const ran = [];
    for (const id of readdirSync(join(SOURCES, "locks")).sort()) {
      const record = JSON.parse(readFileSync(join(SOURCES, "records", `${id}.json`), "utf8"));
      const { install } = record.cli;
      const into = join(work, "engines", id);
      mkdirSync(into, { recursive: true });
      for (const file of ["package.json", "package-lock.json"]) {
        copyFileSync(join(SOURCES, "locks", id, file), join(into, file));
      }
      assert.equal(sha256Hex(readFileSync(join(into, "package-lock.json"), "utf8")),
                   install.lock_sha256, `${id}'s lock is not its record's`);
      const npm = spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
                            { cwd: into, encoding: "utf8" });
      assert.equal(npm.status, 0, `npm ci of ${id}'s lock: ${npm.stderr}`);
      const bin = engineBin(join(work, "engines"), record);
      if (!head(realpathSync(bin)).startsWith("#!/usr/bin/env node")) {
        console.log(`${id}: its CLI starts by no Node`);
        continue;
      }
      const home = join(work, "homes", id);
      mkdirSync(home, { recursive: true });
      const argv = install.verify_argv.map((arg) => arg.replaceAll("{bin}", bin));
      const done = spawnSync(argv[0], argv.slice(1), {
        encoding: "utf8", env: { PATH: runnerPath(at), HOME: home } });
      assert.ok(done.status === 0 && done.stdout.includes(install.version),
                `${id} on the app's Node (${done.status}): ${done.stdout}${done.stderr}`);
      console.log(`${id} on the app's Node: ${done.stdout.trim()}`);
      ran.push(id);
    }
    assert.notDeepEqual(ran, [], "no engine's CLI starts by Node");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const CHECKS = Object.freeze({ fuses, archive, launch, "user-data": userData, runtime,
                               "as-node-off": asNodeOff, engines });

if (process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [check, ...args] = process.argv.slice(2);
  const at = args.indexOf("--packaged");
  if (!Object.hasOwn(CHECKS, check) || at < 0) {
    console.error(`usage: packaged.mjs ${Object.keys(CHECKS).join("|")} --packaged <dir>`);
    process.exit(2);
  }
  await CHECKS[check](join(resolve(args[at + 1]), `${PRODUCT}.app`));
}
