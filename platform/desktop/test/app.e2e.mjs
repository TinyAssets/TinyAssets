// The desktop app end to end: the real app (`app/main.ts`) in Electron, through Playwright,
// signing in at the real doors in workerd (`doors/test/e2e-doors.mjs`) through the owner's
// own browser, which a second Electron process stands in for (`browser.cjs`). Both believe they
// talk to the doors' origin: their resolvers send our hosts to the local workerd
// (`--host-resolver-rules`), and nothing else resolves but the loopback the app listens on.
// The app's "open in the browser" is the one call the test takes over in its main process
// (`shell.openExternal`), so the address it opens is handed to the stand-in browser; the doors'
// answers the test gives in their place (`net.fetch`) are a renewal refused for a while and an
// edge's page.
//
// First a computer with no keychain (`--password-store=basic`, Chromium's fixed key, as on a
// Linux desktop with no keyring): the app keeps no sign-in and says so. Then one with a
// keychain (`keychain.cjs`, loaded before the app's entry, since no CI runner has one): the
// sign-in kept across restarts, and forgotten only when it cannot be read or the doors no
// longer know it; then this computer paired, the owner approving it in their own app in the
// stand-in browser, its key kept, its link to the doors' `/device` open and present, and
// removed from either end. A window closed quits the app while it is unpaired, and only hides
// while paired, the app and its link running on until a second launch shows it again
// (`untangle/desktop-keep-awake`). Its quit asks its runner to stop and waits for it, the runner
// exiting 0 by its `stop`, not killed at `END_MS`, a utility process's network still answering
// while the quit is held (`untangle/desktop-quit-settles`). The test answers in the doors'
// place only a poll's `slow_down` and a pairing gone before its claim, each once. Electron
// runs with no display (`--ozone-platform=headless`) and without Chromium's OS sandbox
// (`--no-sandbox`), which a CI runner's user namespaces and a root user refuse; the window's
// own renderer sandbox (`sandbox: true`) is unchanged.
//
// Run: `npm run test:app` in platform/desktop. Electron fetches its binary at its first launch.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { spawn, spawnSync } from "node:child_process";

import electronBinary from "electron";
import { _electron as electron } from "playwright";

import { installed } from "../../ci/deps.ts";
import { PLATFORM } from "../../ci/paths.ts";
import { workerConfig } from "../../ci/workers.ts";
import { DEVICE_TOKEN_PATH, KEY_SETTLED_S, PAIR_INTERVAL_S } from "../../contract/src/device.ts";
import {
  APP_RESOURCE, DESKTOP_CLIENT, HOST, ORIGIN,
} from "../../contract/src/identity.ts";
import { KEY_NAME_MAX } from "../../contract/src/limits.ts";
import { HAND_OFF_HOSTS, startDoors } from "../../doors/test/e2e-doors.mjs";
import { runnerAt } from "../app/runner-bundle.ts";
import { buildHooks } from "../build/runner.mjs";
import { NODE_RELEASE } from "../install/runtime.ts";
import { dataFolder } from "../runner/layout.ts";

installed();
const HERE = dirname(fileURLToPath(import.meta.url));
const MAIN = join(HERE, "..", "app", "main.ts");
const WHO = `user_${randomBytes(16).toString("hex")}`;
const USER_DATA = mkdtempSync(join(tmpdir(), "ta-desktop-"));
/** The stand-in browser's own profile: Electron's default one is shared by every run. */
const BROWSER_DATA = mkdtempSync(join(tmpdir(), "ta-desktop-browser-"));
/** The test keychain's marks (`keychain.cjs`): its seal now, and one under a rotated key. */
const SEAL = "test-keychain:";
const ROTATED = "test-keychain-rotated:";
const ENV = Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => !/proxy|^NODE_OPTIONS$/i.test(name)));

let mf;
let port;
let desktop;
let window;
let browser;
let tab;

/** Electron's switches for both processes: our hosts to workerd, no display, no OS sandbox. */
function switches(at) {
  const local = [HOST, ...HAND_OFF_HOSTS].map((host) => `MAP ${host}:443 127.0.0.1:${at}`);
  return ["--no-sandbox", "--ozone-platform=headless", "--disable-gpu", "--no-proxy-server",
          // workerd's self-signed certificate stands in for the public one.
          "--ignore-certificate-errors",
          `--host-resolver-rules=${local.join(", ")}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`];
}

/** What the apps launched have written to their output, the device runner's among it. */
let said = "";
/** Each wait on what the apps say, told at each write. */
const hearing = new Set();

/** Resolves once what the apps said matches `pattern`; rejects past `ms`, a liveness bound. */
function hear(pattern, ms) {
  return new Promise((resolve, reject) => {
    const check = () => {
      if (pattern.test(said)) {
        hearing.delete(check);
        clearTimeout(bound);
        resolve();
      }
    };
    const bound = setTimeout(() => {
      hearing.delete(check);
      reject(new Error(`the apps never said ${pattern}; they said: ${said}`));
    }, ms);
    hearing.add(check);
    check();
  });
}

/** The environment that puts the device runner's data folder under `dir` (`runner/layout.ts`). */
const dataHome = (dir) => ({ XDG_DATA_HOME: join(dir, "data") });

/**
 * The app's own data (Electron's `userData`) for a launch on `dir`: in the runner's data folder,
 * as `main.ts` sets it, made here for a test that writes there before the app starts.
 */
function appData(dir) {
  const folder = join(dataFolder("linux", dataHome(dir)), "app");
  mkdirSync(folder, { recursive: true });
  return folder;
}

/**
 * The desktop app on `dir`, its doors at `at`, `store` its keychain's switches and env; its
 * device runner's data folder, and its own data in it (`appData`), under `dir`, the bundle
 * `build:runner` wrote before the test.
 */
async function launch(dir, at, store) {
  const app = await electron.launch({
    env: { ...ENV, ...store.env, ...dataHome(dir) },
    args: [...switches(at), ...store.args, MAIN] });
  for (const stream of [app.process().stdout, app.process().stderr]) {
    stream?.on("data", (chunk) => {
      said += String(chunk);
      for (const check of [...hearing]) {
        check();
      }
    });
  }
  try {
    return { app, page: await app.firstWindow() };
  } catch (error) {
    // No window: the app's main failed to load or start, and may not quit when asked. Its
    // whole group killed here (Playwright starts it as a group's leader), since no hook holds
    // it to close, so the suite never waits on it; and its own words said, loudly.
    process.kill(-app.process().pid, "SIGKILL");
    throw new Error(`the app opened no window (${error.message}); it said: ${said}`);
  }
}

/**
 * `app`'s requests to the doors answered by the test in their place: the owner surface's by
 * `answers.api`, the token endpoint's by `answers.token`, the pairing's poll by `answers.poll`,
 * each `{ status, type, body }`, and every other request, or every one when `answers` is
 * empty, by the doors themselves.
 */
async function doorsAnswer(app, answers) {
  await app.evaluate(({ net }, [given, poll]) => {
    globalThis.doorsFetch ??= net.fetch;
    const real = globalThis.doorsFetch;
    net.fetch = async (url, init) => {
      const { pathname } = new URL(url);
      const answer = pathname.startsWith("/app/api/") ? given.api
        : pathname === "/oauth/token" ? given.token
          : pathname === poll ? given.poll : undefined;
      return answer === undefined ? real(url, init)
        : new Response(answer.body, { status: answer.status,
                                      headers: { "Content-Type": answer.type } });
    };
  }, [answers, DEVICE_TOKEN_PATH]);
}

/** A loopback port nothing listens on: the doors out of reach. */
async function closedPort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port: free } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return free;
}

/**
 * The next address `app` asks the system to open, once it asks: the app's own
 * `shell.openExternal`, taken over in its main process for that one call.
 */
async function nextOpened(app) {
  await app.evaluate(({ shell }) => {
    globalThis.opened = new Promise((resolve) => {
      shell.openExternal = async (url) => resolve(url);
    });
  });
  return { url: () => app.evaluate(() => globalThis.opened) };
}

/** The text of the loopback page the owner's browser landed on. */
async function landed() {
  await tab.waitForURL(/^http:\/\/127\.0\.0\.1:/);
  return await tab.evaluate(() => document.body.innerText.trim());
}

/** Whether `app`'s one window is shown, once it is `visible`; a liveness bound only. */
async function windowShown(app, visible) {
  const shown = () => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((one) => one.isVisible()));
  for (const deadline = Date.now() + 10_000;
    JSON.stringify(await shown()) !== JSON.stringify([visible]);) {
    assert.ok(Date.now() < deadline, `the window is not ${visible ? "shown" : "hidden"}: ${
      JSON.stringify(await shown())}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** `app`'s one window closed, as its close button closes it. */
function closeWindow(app) {
  return app.evaluate(({ BrowserWindow }) => {
    setImmediate(() => BrowserWindow.getAllWindows()[0].close());
  });
}

/** The main text of `page`, once `text` is in it. */
async function shown(text, page) {
  await page.getByText(text).first().waitFor();
  return await page.locator("main").innerText();
}

before(async () => {
  mf = await startDoors(WHO);
  port = new URL(await mf.ready).port;
  ({ app: desktop, page: window } = await launch(USER_DATA, port,
                                                 { args: ["--password-store=basic"], env: {} }));
  browser = await electron.launch({ env: ENV,
                                    args: [...switches(port), `--user-data-dir=${BROWSER_DATA}`,
                                           join(HERE, "browser.cjs")] });
  tab = await browser.firstWindow();
}, { timeout: 300_000 });

after(async () => {
  await desktop?.close();
  await browser?.close();
  await mf?.dispose();
  rmSync(USER_DATA, { recursive: true, force: true });
  rmSync(BROWSER_DATA, { recursive: true, force: true });
});

test("the owner signs in in their own browser, and the window shows their plan and runs",
     { timeout: 120_000 }, async () => {
  assert.match(await shown("Sign in to use TinyAssets", window),
               /Signing in opens your browser\./);
  const opened = await nextOpened(desktop);
  await window.getByRole("button", { name: "Sign in" }).click();
  await shown("Finish signing in in your browser.", window);
  const asked = new URL(await opened.url());
  assert.equal(`${asked.origin}${asked.pathname}`, `${ORIGIN}/authorize`);
  const query = asked.searchParams;
  assert.equal(query.get("client_id"), DESKTOP_CLIENT);
  assert.equal(query.get("resource"), APP_RESOURCE);
  assert.equal(query.get("code_challenge_method"), "S256");
  const back = new URL(query.get("redirect_uri"));
  assert.equal(back.hostname, "127.0.0.1");
  assert.equal(back.pathname, "/signed-in");
  // Another page on this computer guessing the port is refused, and the sign-in waits on.
  const forged = await fetch(`${back.href}?code=forged&state=forged`);
  assert.equal(forged.status, 400);
  await shown("Finish signing in in your browser.", window);

  await tab.goto(asked.href);
  assert.equal(await landed(),
               "You are signed in to TinyAssets on this computer. You can close this tab.");
  const main = await shown("Your plan: Free", window);
  assert.match(main, /Sandboxes at once: 5\./);
  assert.match(main, /Storage: .+ used of .+\./);
  assert.match(main, /Recent runs\s+No runs yet\./);
  // No keychain: nothing of the sign-in is written, and the window says so.
  assert.match(main, /you will sign in again each time you open the app/);
  assert.equal(existsSync(join(appData(USER_DATA), "signin.bin")), false);
  // The owner's browser holds no session of the app's, which the app could never close.
  assert.deepEqual(await browser.evaluate(({ session }) =>
    session.defaultSession.cookies.get({ name: "__Host-ta-owner" })), []);
});

test("the window runs only what the app ships: no Node, no new window, no permission",
     async () => {
  assert.equal(window.url(), "app://page/index.html");
  assert.deepEqual(await window.evaluate(async () => ({
    node: typeof require !== "undefined" || typeof process !== "undefined",
    popup: window.open("https://example.com/") !== null,
    permission: await Notification.requestPermission(),
  })), { node: false, popup: false, permission: "denied" });
});

test("Open TinyAssets opens the owner's app in their browser", async () => {
  const opened = await nextOpened(desktop);
  await window.getByRole("button", { name: "Open TinyAssets" }).click();
  assert.equal(await opened.url(), APP_RESOURCE);
});

test("signing out ends the sign-in, and the window asks for one again", async () => {
  await window.getByRole("button", { name: "Sign out" }).click();
  await shown("Sign in to use TinyAssets", window);
});

test("a sign-in refused in the browser says why, in the doors' words, and one cancelled " +
     "stops listening", { timeout: 60_000 }, async () => {
  let opened = await nextOpened(desktop);
  await window.getByRole("button", { name: "Sign in" }).click();
  let asked = new URL(await opened.url());
  const back = new URL(asked.searchParams.get("redirect_uri"));
  back.search = new URLSearchParams({ state: asked.searchParams.get("state"),
                                      error: "access_denied",
                                      error_description: "the owner said no" }).toString();
  await tab.goto(back.href);
  assert.match(await landed(), /^The sign-in did not finish: the owner said no\./);
  await shown("The sign-in did not finish: the owner said no.", window);

  opened = await nextOpened(desktop);
  await window.getByRole("button", { name: "Sign in" }).click();
  asked = new URL(await opened.url());
  await window.getByRole("button", { name: "Cancel" }).click();
  await shown("The sign-in was cancelled.", window);
  await assert.rejects(fetch(asked.searchParams.get("redirect_uri")));
});

// Last of this window's: Playwright then waits on the page's refused navigation, so the URL
// is read from the app's own main process.
test("the pinned Node the app hands its runner runs the device's hook program", async () => {
  // A run's hooks start the hook program by the Node the app's host hands its runner
  // (`runnerAt` `node`, `runner/layout.ts` `node`), the release's pinned one, which a run from
  // this tree has as a release does: it answers as this Node does, an unknown command refused
  // by its usage exit.
  const pinned = runnerAt(join(HERE, "..")).node;
  assert.equal(spawnSync(pinned, ["--version"], { encoding: "utf8" }).stdout.trim(),
               NODE_RELEASE.version);
  const program = join(USER_DATA, "hooks.cjs");
  writeFileSync(program, await buildHooks());
  const run = (binary) => spawnSync(binary, ["--no-warnings", program, "no-such-command"],
                                    { env: ENV, encoding: "utf8" });
  const node = run(process.execPath);
  const ran = run(pinned);
  assert.match(node.stderr, /ta-device: no hook command no-such-command/);
  assert.notEqual(node.status, 0);
  assert.deepEqual([ran.status, ran.stderr], [node.status, node.stderr]);
});

test("the window never leaves the app's own page", async () => {
  const page = window.url();
  await window.evaluate(() => {
    location.href = "https://example.com/";
  });
  const now = await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getURL());
  assert.equal(now, page);
});

test("closing the window of an app not paired quits it", { timeout: 30_000 }, async () => {
  const quit = desktop.waitForEvent("close");
  await closeWindow(desktop);
  await quit;
  desktop = undefined;
});

describe("on a computer with a keychain", () => {
  const kept = mkdtempSync(join(tmpdir(), "ta-desktop-kept-"));
  const file = join(appData(kept), "signin.bin");
  const keychain = { args: ["-r", join(HERE, "keychain.cjs")],
                     env: { KEYCHAIN_SEAL: SEAL, KEYCHAIN_ROTATED: ROTATED } };
  /** A keychain that opens but refuses to seal: locked, or its prompt refused. */
  const locked = { ...keychain, env: { ...keychain.env, KEYCHAIN_LOCKED: "1" } };
  let app;
  let page;

  /** The app started again on the same computer, its doors at `at`, with `store`. */
  async function restart(at, store) {
    await app?.close();
    ({ app, page } = await launch(kept, at, store));
  }

  before(async () => {
    await desktop?.close();
    desktop = undefined;
  });

  after(async () => {
    await app?.close();
    rmSync(kept, { recursive: true, force: true });
  });

  test("a kept sign-in the keychain cannot open is forgotten, and the app opens signed out " +
       "saying so", async () => {
    // A seal cut short, as a crash mid-write or a reset keychain leaves it.
    writeFileSync(file, SEAL.slice(0, 5));
    await restart(port, keychain);
    const main = await shown("could not be read, so it was forgotten", page);
    assert.match(main, /Sign in to use TinyAssets/);
    assert.doesNotMatch(main, /no keychain/);
    assert.equal(existsSync(file), false);
  });

  test("a sign-in is kept in the keychain, and the app opens signed in at its next start",
       { timeout: 60_000 }, async () => {
    const opened = await nextOpened(app);
    await page.getByRole("button", { name: "Sign in" }).click();
    await tab.goto(await opened.url());
    await landed();
    await shown("Your plan: Free", page);
    assert.match(readFileSync(file, "utf8"), new RegExp(`^${SEAL}.`));
    await restart(port, keychain);
    assert.doesNotMatch(await shown("Your plan: Free", page), /could not be read/);
  });

  test("a kept sign-in sealed under a key the system rotated is sealed again at once, and " +
       "doors out of reach leave it kept", async () => {
    const token = readFileSync(file, "utf8").slice(SEAL.length);
    await app.close();
    app = undefined;
    writeFileSync(file, `${ROTATED}${token}`);
    await restart(await closedPort(), keychain);
    await shown("TinyAssets could not be reached", page);
    assert.equal(readFileSync(file, "utf8"), `${SEAL}${token}`);
  });

  test("a kept sign-in whose seal the keychain refuses to renew still opens the app signed in",
       async () => {
    const token = readFileSync(file, "utf8").slice(SEAL.length);
    await app.close();
    app = undefined;
    writeFileSync(file, `${ROTATED}${token}`);
    await restart(await closedPort(), locked);
    assert.match(await shown("TinyAssets could not be reached", page), /Sign out/);
    assert.equal(readFileSync(file, "utf8"), `${ROTATED}${token}`);
  });

  test("a renewal the doors refuse for a while, or an edge's page in their place, leaves the " +
       "sign-in kept, in the doors' words or the status", async () => {
    await restart(port, keychain);
    await shown("Your plan: Free", page);
    const before = readFileSync(file, "utf8");
    const expired = { status: 401, type: "application/json",
                      body: JSON.stringify({ error: "sign in required" }) };
    const edge = { status: 502, type: "text/html; charset=utf-8", body: "<h1>Bad gateway</h1>" };
    const maintenance = { status: 503, type: "application/json", body: JSON.stringify({
      error: "temporarily_unavailable", error_description: "the doors are in maintenance" }) };
    for (const [answers, words] of [
      // Every read expired and every renewal refused, as in the doors' maintenance window.
      [{ api: expired, token: maintenance },
       "TinyAssets refused the sign-in: the doors are in maintenance."],
      [{ api: expired, token: edge }, "TinyAssets refused the sign-in: status 502."],
      [{ api: edge }, "TinyAssets answered: status 502."],
    ]) {
      await doorsAnswer(app, answers);
      await nextOpened(app);
      await page.getByRole("button", { name: "Open TinyAssets" }).click();
      assert.match(await shown(words, page), /Sign out/);
      assert.equal(readFileSync(file, "utf8"), before);
    }
    await doorsAnswer(app, {});
  });

  test("a kept sign-in the doors no longer know is forgotten at its renewal", async () => {
    const before = readFileSync(file, "utf8");
    await page.getByRole("button", { name: "Sign out" }).click();
    await shown("Sign in to use TinyAssets", page);
    assert.equal(existsSync(file), false);
    // The sign-out ended the grant, as a revoke in the owner's app would: the kept file from
    // before it is a sign-in the doors no longer know.
    await app.close();
    app = undefined;
    writeFileSync(file, before);
    await restart(port, keychain);
    assert.match(await shown("TinyAssets refused the sign-in", page),
                 /Sign in to use TinyAssets/);
    assert.equal(existsSync(file), false);
  });

  // -- Pairing this computer ---------------------------------------------------------------

  /** This computer's name, as the app gives it to the doors. */
  const NAME = hostname().slice(0, KEY_NAME_MAX);
  const device = join(appData(kept), "device.bin");
  /** The owner's own app in their browser, its devices screen's paired list. */
  const pairedList = () => tab.locator("section", { has: tab.getByRole("heading",
                                                                        { name: "Paired" }) });

  /** The device key kept in the keychain's seal (`keychain.cjs`), and the seal. */
  function keptDevice() {
    const sealed = readFileSync(device, "utf8");
    assert.ok(sealed.startsWith(SEAL), "the pairing is sealed by the keychain");
    return JSON.parse(sealed.slice(SEAL.length));
  }

  /** Every file under `dir` but `except`, each one's bytes as text. */
  function filesBut(dir, except) {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && join(entry.parentPath, entry.name) !== except)
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), "latin1"));
  }

  /** The owner's devices screen, fresh, in their browser. */
  async function devicesScreen() {
    await tab.goto("about:blank");
    await tab.goto(`${ORIGIN}/app#devices`);
    await tab.getByRole("heading", { name: "Your computers" }).waitFor();
  }

  /**
   * "Pair this computer" pressed in the window: the address the app opened in the owner's
   * browser, and the code the window shows, which that address carries.
   */
  async function askToPair() {
    const opened = await nextOpened(app);
    await page.getByRole("button", { name: "Pair this computer" }).click();
    const asked = new URL(await opened.url());
    const shownCode = (await shown("Approve this computer in TinyAssets", page))
      .match(/shows the code ([A-Z]{4}-[A-Z]{4})/)[1];
    return { asked, code: shownCode };
  }

  /** The owner's answer to the pairing at `asked`, given in their own app. */
  async function answer(asked, code, button) {
    await tab.goto("about:blank");
    await tab.goto(asked.href);
    const row = tab.locator("li", { hasText: code });
    await row.getByText(/^This is the code from the link you opened/).waitFor();
    assert.match(await row.innerText(), new RegExp(`calling itself ${NAME} \\(`));
    await row.getByRole("button", { name: button }).click();
  }

  /**
   * The doors' poll answered `slow_down` once in their place; each poll's answer recorded, its
   * `error`, or null for the device's key.
   */
  async function slowedOnce() {
    await app.evaluate(({ net }, path) => {
      globalThis.doorsFetch ??= net.fetch;
      const real = globalThis.doorsFetch;
      globalThis.polls = [];
      net.fetch = async (url, init) => {
        if (new URL(url).pathname !== path) {
          return real(url, init);
        }
        const answer = globalThis.polls.length === 0
          ? Response.json({ error: "slow_down" }, { status: 400 }) : await real(url, init);
        globalThis.polls.push((await answer.clone().json()).error ?? null);
        return answer;
      };
    }, DEVICE_TOKEN_PATH);
    return { answers: () => app.evaluate(() => globalThis.polls) };
  }

  /** This computer paired end to end, the owner approving it in their own app. */
  async function paired() {
    const { asked, code } = await askToPair();
    await answer(asked, code, "Pair it");
    await shown("Online:", page);
  }

  test("the computer pairs by the code it shows, approved in the owner's app, polling as " +
       "the doors ask; its key kept only in the keychain, its link attached and present",
       { timeout: 120_000 }, async () => {
    await restart(port, keychain);
    const opened = await nextOpened(app);
    await page.getByRole("button", { name: "Sign in" }).click();
    await tab.goto(await opened.url());
    await landed();
    await shown("Pair this computer", page);
    // The owner, signed in to their own app in their browser, as they approve a pairing.
    await tab.goto(`${ORIGIN}/app`);
    await tab.getByRole("button", { name: "Sign in" }).click();
    await tab.getByRole("link", { name: "Your computers" }).waitFor();

    const poll = await slowedOnce();
    const before = said.length;
    const { asked, code } = await askToPair();
    assert.equal(`${asked.origin}${asked.pathname}${asked.hash}`,
                 `${APP_RESOURCE}#devices/${code}`);
    assert.match(await page.locator("main").innerText(),
                 new RegExp(`go to ${APP_RESOURCE}#devices and approve`));
    await answer(asked, code, "Pair it");
    await tab.locator(".message.good", { hasText: `Paired ${NAME}.` }).waitFor();
    const main = await shown("Online:", page);
    assert.match(main, new RegExp(`Paired as ${NAME}\\.`));
    // With no protected install here, the app says it holds none of the owner's rules, and
    // where their runs go instead (`device-root-install.md` §9); the owner's app says the same.
    assert.match(main, /Your rules aren't held on this computer: it has no protected copy /);
    assert.match(main, /which installs once from TinyAssets' signed release, with an /);
    assert.match(main, /So runs with rules or hooks go to your sandbox, and runs with neither /);
    assert.doesNotMatch(main, /Here your rules hold/);
    // RFC 8628 §3.5, read from the app's record of each wait it chose, never from a clock:
    // the first poll waits the interval the doors asked, and a `slow_down` adds 5 s to it. The
    // app's lines are the only witness of those first two waits: the doors judge a poll only
    // against one before it (`owner/src/devices.ts` `claim`), and the first is answered here.
    // From the third on, their rule, `slow_down` to a poll sooner than its interval, holds too.
    const answers = await poll.answers();
    const WAIT = /this computer's pairing polls the doors in (\d+) s/g;
    // Each of this pairing's waits said: counted only past what was said before it.
    await hear(new RegExp(`^[\\s\\S]{${before}}([\\s\\S]*?${WAIT.source}){${answers.length}}`),
               5_000);
    const waits = [...said.slice(before).matchAll(WAIT)].map(([, seconds]) => Number(seconds));
    assert.deepEqual({ answers, waits }, {
      answers: ["slow_down", ...answers.slice(1, -1).map(() => "authorization_pending"), null],
      waits: [PAIR_INTERVAL_S, ...answers.slice(1).map(() => PAIR_INTERVAL_S + 5)] });
    await doorsAnswer(app, {});

    // The key is in the keychain's seal, and in no other file of the app's.
    const { device_key: key } = keptDevice();
    assert.match(key, /^ta_key_[0-9a-f]{16}_/);
    assert.equal(filesBut(kept, device).some((text) => text.includes(key)), false);
    // Its runner, the built bundle in the app's utility process, answered the attach's check
    // with its report, through the app's own network, and the doors took it.
    await hear(/answered its check \d+/, 30_000);
    assert.equal(said.includes("could not start"), false);
    // The owner's app, still the page they paired it on, with no reload: its list reads itself
    // again after the approval until the computer is on, its socket open and attached, and has
    // said what it installed.
    const row = pairedList().locator("li", { hasText: NAME });
    await row.getByText("on now").waitFor();
    await row.getByText("Its protected copy of TinyAssets isn't installed").waitFor();
    assert.equal(new URL(tab.url()).hash, asked.hash);
  });

  test("the app opens paired at its next start, from its kept key alone", async () => {
    await restart(port, keychain);
    assert.match(await shown("Online:", page), new RegExp(`Paired as ${NAME}\\.`));
    await devicesScreen();
    assert.equal(await pairedList().locator("li").count(), 1);
  });

  test("closing the paired window leaves the app running and its computer on, the window " +
       "saying so, and a second launch shows it again", { timeout: 60_000 }, async () => {
    assert.ok((await shown("Online:", page)).includes("Closing this window keeps TinyAssets " +
      "running, so your runs here go on. Open TinyAssets again to come back, or quit it below, " +
      "or from its icon in the menu bar or tray where your desktop shows one."));
    await closeWindow(app);
    await windowShown(app, false);
    // Still running, its link still open: the owner's app still has it on.
    assert.equal(app.process().exitCode, null);
    await devicesScreen();
    await pairedList().locator("li", { hasText: NAME }).getByText("on now").waitFor();
    // Opening TinyAssets again: a second launch on the same computer hands over to it and
    // quits.
    const second = spawn(electronBinary, [...switches(port), ...keychain.args, MAIN],
                         { env: { ...ENV, ...keychain.env, ...dataHome(kept) },
                           stdio: "ignore" });
    assert.equal(await new Promise((resolve) => second.once("exit", resolve)), 0);
    await windowShown(app, true);
  });

  test("Quit TinyAssets in the paired window stops its runner by its stop, the network still " +
       "answering while the quit waits, and quits the app, which opens paired again",
       { timeout: 60_000 }, async () => {
    // A utility process, as the runner is, asked to fetch the doors once the quit is held at
    // `will-quit`, holding it until answered: what it says is the runner's network then. The
    // probe's hold would hide the app's own, so whether the app's own `will-quit` held the quit
    // is read apart, from the event (a listener put first counts the app's `preventDefault`).
    const probe = join(kept, "quit-probe.mjs");
    writeFileSync(probe, `import { net } from "electron";
process.parentPort.once("message", async ({ data }) => {
  try {
    process.parentPort.postMessage("status " + (await net.fetch(data)).status);
  } catch (error) {
    process.parentPort.postMessage("failed: " + error.message);
  }
});
`);
    await app.evaluate(({ app: quitting, utilityProcess }, [script, url]) => {
      let probed = null;
      let held = 0;
      const holds = new WeakMap();
      quitting.prependListener("will-quit", (event) => {
        const prevent = event.preventDefault.bind(event);
        holds.set(event, prevent);
        held = 0;
        event.preventDefault = () => {
          held += 1;
          prevent();
        };
      });
      quitting.on("will-quit", (event) => {
        if (probed === null) {
          console.log(`the app's own will-quit held the quit: ${held > 0}`);
        }
        if (probed === "done") {
          return;
        }
        holds.get(event)();
        if (probed !== null) {
          return;
        }
        probed = "asked";
        const child = utilityProcess.fork(script);
        child.once("message", (answer) => {
          console.log(`the quit's network, from a utility process while it was held: ${answer}`);
          probed = "done";
          child.kill();
          quitting.quit();
        });
        child.postMessage(url);
      });
    }, [probe, `${ORIGIN}/app`]);
    const start = said.length;
    const exited = new Promise((resolve) => app.process().once("exit", resolve));
    // The quit may close the page before the click returns, so the exit is the proof (5 s).
    await page.getByRole("button", { name: "Quit TinyAssets" }).click().catch(async (error) => {
      const timer = new Promise((resolve) => setTimeout(resolve, 5_000, "running"));
      if (await Promise.race([exited, timer]) === "running") {
        throw error;
      }
    });
    assert.equal(await exited, 0);
    // The runner asked by its `stop` and gone by it: the app's own record of its end
    // (`runner-host.ts` `#end`) says `exit 0`, where one it killed at `END_MS` says `exit null`.
    const quit = said.slice(start);
    const stopped = /this computer's runner stopped \d+ ms after it was asked \(exit (\S+)\)/;
    const [, code] = quit.match(stopped) ?? [];
    // What the quit measured, said in CI's log whether it passes or not.
    console.log(quit.split("\n").filter((line) => /runner stopped|the quit's|will-quit held/
      .test(line)).join("\n"));
    assert.match(quit, /the app's own will-quit held the quit: true/);
    assert.equal(code, "0", quit);
    assert.match(quit, /the quit's network, from a utility process while it was held: status 200/);
    ({ app, page } = await launch(kept, port, keychain));
    assert.match(await shown("Online:", page), new RegExp(`Paired as ${NAME}\\.`));
  });

  test("a removal in the owner's app closes the link, and the app forgets the key and says " +
       "so", async () => {
    await devicesScreen();
    const row = pairedList().locator("li", { hasText: NAME });
    await row.getByRole("button", { name: "Remove" }).click();
    await row.getByRole("button", { name: "Remove it" }).click();
    assert.match(await shown("This computer was removed from your account", page),
                 /Pair this computer/);
    assert.equal(existsSync(device), false);
  });

  test("a pairing the owner refuses, or that is gone before its claim, stops and says so; " +
       "one a quit left is ended at the app's next start", { timeout: 90_000 }, async () => {
    let { asked, code } = await askToPair();
    await answer(asked, code, "Not mine");
    await shown("The pairing was refused in TinyAssets.", page);
    await doorsAnswer(app, { poll: { status: 400, type: "application/json",
                                     body: JSON.stringify({ error: "expired_token" }) } });
    ({ asked, code } = await askToPair());
    assert.match(await shown("This pairing has ended, and this computer is not paired", page),
                 /Pair this computer/);
    await doorsAnswer(app, {});
    assert.equal(existsSync(device), false);
    // A pairing asked, then the app quit while it waits: it lives as its row, so the app ends
    // it at the doors when it next starts, and the owner's list no longer offers it.
    ({ asked, code } = await askToPair());
    await devicesScreen();
    await tab.locator("li", { hasText: code }).waitFor();
    await restart(port, keychain);
    await shown("Pair this computer", page);
    const until = Date.now() + 15_000;
    for (;;) {
      await devicesScreen();
      await tab.locator("section", { hasText: "Waiting for you" }).waitFor();
      if (await tab.locator("li", { hasText: code }).count() === 0) {
        break;
      }
      assert.ok(Date.now() < until, `the pairing ${code} still waits after the app's restart`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  });

  test("a key the doors' directory does not hold yet, right after its claim, is retried " +
       "until it attaches; one removed while the app was closed is forgotten at its next " +
       "start", { timeout: 90_000 }, async () => {
    await paired();
    await app.close();
    app = undefined;
    // KV's lag right after the claim, as a location the entry has not reached yet sees it.
    const directory = await mf.getKVNamespace("DIRECTORY",
                                              workerConfig(join(PLATFORM, "doors")).name);
    const { device_id: id } = keptDevice();
    const entry = await directory.get(`k:${id}`);
    await directory.delete(`k:${id}`);
    await restart(port, keychain);
    assert.match(await shown("Offline: device_key_unknown", page),
                 new RegExp(`Paired as ${NAME}\\.`));
    await directory.put(`k:${id}`, entry);
    await shown("Online:", page);
    await app.close();
    app = undefined;
    // Paired long enough ago that the directory surely holds its key everywhere.
    const kept = keptDevice();
    writeFileSync(device, `${SEAL}${JSON.stringify({ ...kept,
      claimed_at: kept.claimed_at - KEY_SETTLED_S * 1000 })}`);
    await devicesScreen();
    const row = pairedList().locator("li", { hasText: NAME });
    await row.getByRole("button", { name: "Remove" }).click();
    await row.getByRole("button", { name: "Remove it" }).click();
    await tab.getByText("No computer is paired.").waitFor();
    // The doors' directory no longer holds the key, past its settling: the app forgets it.
    await restart(port, keychain);
    await shown("This computer was removed from your account", page);
    assert.equal(existsSync(device), false);
  });

  test("Unpair removes the computer at the doors, then forgets its key", { timeout: 60_000 },
       async () => {
    await paired();
    await page.getByRole("button", { name: "Unpair" }).click();
    await shown("Pair this computer", page);
    assert.equal(existsSync(device), false);
    await devicesScreen();
    await tab.getByText("No computer is paired.").waitFor();
  });

  test("a kept pairing the keychain cannot open is forgotten, and the app says so",
       async () => {
    writeFileSync(device, SEAL.slice(0, 5));
    await restart(port, keychain);
    assert.match(await shown("The pairing kept on this computer could not be read", page),
                 /Pair this computer/);
    assert.equal(existsSync(device), false);
  });

  test("a key the keychain refuses to seal pairs nothing, and says so; signing out unpairs a " +
       "computer paired", { timeout: 90_000 }, async () => {
    await restart(port, locked);
    const { asked, code } = await askToPair();
    await answer(asked, code, "Pair it");
    assert.match(await shown("This computer's keychain did not keep its key", page),
                 /Pair this computer/);
    assert.equal(existsSync(device), false);
    await devicesScreen();
    await tab.getByText("No computer is paired.").waitFor();
    await restart(port, keychain);
    await paired();
    await page.getByRole("button", { name: "Sign out" }).click();
    await shown("Sign in to use TinyAssets", page);
    await devicesScreen();
    await tab.getByText("No computer is paired.").waitFor();
  });

  test("a pairing whose sign-in ended without a sign-out is neither shown nor unpaired under " +
       "another account that signs in, and is left for its own account to remove",
       { timeout: 90_000 }, async () => {
    await restart(port, keychain);
    let opened = await nextOpened(app);
    await page.getByRole("button", { name: "Sign in" }).click();
    await tab.goto(await opened.url());
    await landed();
    await paired();
    // The owner's sign-in ends without a sign-out here, as a sign-out elsewhere ends it: every
    // read expired and its renewal no longer known.
    await doorsAnswer(app, {
      api: { status: 401, type: "application/json",
             body: JSON.stringify({ error: "sign in required" }) },
      token: { status: 400, type: "application/json",
               body: JSON.stringify({ error: "invalid_grant" }) } });
    // The next read finds it ended: Open TinyAssets reads again, unless a change of the link
    // already did (the device runner reattaches it once it starts, which may be after the
    // first "Online"), and the window shows the sign-in in its place. The click lands on
    // whichever the window shows.
    await nextOpened(app);
    await page.getByRole("button", { name: "Open TinyAssets" })
      .or(page.getByText("Sign in to use TinyAssets")).first().click();
    assert.match(await shown("Sign in to use TinyAssets", page),
                 new RegExp(`Paired as ${NAME}\\.[\\s\\S]*To unpair it, sign in`));
    await doorsAnswer(app, {});

    // Someone else signs in on this computer: the identity provider's session is theirs.
    const other = `user_${randomBytes(16).toString("hex")}`;
    await browser.evaluate(({ session }, who) => session.defaultSession.cookies.set({
      url: "https://upstream.test/", name: "who", value: who, secure: true,
      sameSite: "no_restriction" }), other);
    try {
      opened = await nextOpened(app);
      await page.getByRole("button", { name: "Sign in" }).click();
      await tab.goto(await opened.url());
      await landed();
      const main = await shown("This computer's pairing is not one of this account's", page);
      assert.doesNotMatch(main, /Paired as|Unpair/);
      assert.match(main, /Pair this computer/);
      assert.equal(existsSync(device), false);
    } finally {
      await browser.evaluate(({ session }) =>
        session.defaultSession.cookies.remove("https://upstream.test/", "who"));
    }
    // The first owner's computer is still theirs, for them to remove.
    await devicesScreen();
    const row = pairedList().locator("li", { hasText: NAME });
    await row.getByRole("button", { name: "Remove" }).click();
    await row.getByRole("button", { name: "Remove it" }).click();
    await tab.getByText("No computer is paired.").waitFor();
  });
});
