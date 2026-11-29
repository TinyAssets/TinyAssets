// The desktop app end to end: the real app (`app/main.ts`) in Electron, through Playwright,
// signing in at the real doors in workerd (`doors/test/e2e-doors.mjs`) through the owner's
// own browser, which a second Electron process stands in for (`browser.cjs`). Both believe they
// talk to the doors' origin: their resolvers send our hosts to the local workerd
// (`--host-resolver-rules`), and nothing else resolves but the loopback the app listens on.
// The app's "open in the browser" is the one call the test takes over in its main process
// (`shell.openExternal`), so the address it opens is handed to the stand-in browser; a renewal
// refused for a while is the doors' answer the test gives in their place (`net.fetch`).
//
// First a computer with no keychain (`--password-store=basic`, Chromium's fixed key, as on a
// Linux desktop with no keyring): the app keeps no sign-in and says so. Then one with a
// keychain (`keychain.cjs`, loaded before the app's entry, since no CI runner has one): the
// sign-in kept across restarts, and forgotten only when it cannot be read or the doors no
// longer know it. Electron runs with no display (`--ozone-platform=headless`) and without
// Chromium's OS sandbox (`--no-sandbox`), which a CI runner's user namespaces and a root user
// refuse; the window's own renderer sandbox (`sandbox: true`) is unchanged.
//
// Run: `npm run test:app` in platform/desktop. Electron fetches its binary at its first launch.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

import { installed } from "../../ci/deps.ts";
import {
  APP_RESOURCE, DESKTOP_CLIENT, HOST, ORIGIN,
} from "../../contract/src/identity.ts";
import { HAND_OFF_HOSTS, startDoors } from "../../doors/test/e2e-doors.mjs";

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

/** The desktop app on `userData`, its doors at `at`, `store` its keychain's switches. */
async function launch(userData, at, store) {
  const app = await electron.launch({
    env: { ...ENV, KEYCHAIN_SEAL: SEAL, KEYCHAIN_ROTATED: ROTATED },
    args: [...switches(at), ...store, `--user-data-dir=${userData}`, MAIN] });
  return { app, page: await app.firstWindow() };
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

/** The main text of `page`, once `text` is in it. */
async function shown(text, page) {
  await page.getByText(text).first().waitFor();
  return await page.locator("main").innerText();
}

before(async () => {
  mf = await startDoors(WHO);
  port = new URL(await mf.ready).port;
  ({ app: desktop, page: window } = await launch(USER_DATA, port, ["--password-store=basic"]));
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
  assert.equal(existsSync(join(USER_DATA, "signin.bin")), false);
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
test("the window never leaves the app's own page", async () => {
  const page = window.url();
  await window.evaluate(() => {
    location.href = "https://example.com/";
  });
  const now = await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getURL());
  assert.equal(now, page);
});

describe("on a computer with a keychain", () => {
  const kept = mkdtempSync(join(tmpdir(), "ta-desktop-kept-"));
  const file = join(kept, "signin.bin");
  const keychain = ["-r", join(HERE, "keychain.cjs")];
  let app;
  let page;

  /** The app started again on the same computer, its doors at `at`. */
  async function restart(at = port) {
    await app?.close();
    ({ app, page } = await launch(kept, at, keychain));
  }

  before(async () => {
    await desktop.close();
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
    await restart();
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
    await restart();
    assert.doesNotMatch(await shown("Your plan: Free", page), /could not be read/);
  });

  test("a kept sign-in sealed under a key the system rotated is sealed again at once, and " +
       "doors out of reach leave it kept", async () => {
    const token = readFileSync(file, "utf8").slice(SEAL.length);
    await app.close();
    app = undefined;
    writeFileSync(file, `${ROTATED}${token}`);
    await restart(await closedPort());
    await shown("TinyAssets could not be reached", page);
    assert.equal(readFileSync(file, "utf8"), `${SEAL}${token}`);
  });

  test("a renewal the doors refuse for a while leaves the sign-in kept, in the doors' words",
       async () => {
    await restart();
    await shown("Your plan: Free", page);
    const before = readFileSync(file, "utf8");
    // Every read expired and every renewal refused, as in the doors' maintenance window.
    await app.evaluate(({ net }) => {
      const real = net.fetch;
      globalThis.realFetch = real;
      net.fetch = async (url, init) => {
        const { pathname } = new URL(url);
        return pathname.startsWith("/app/api/")
          ? Response.json({ error: "sign in required" }, { status: 401 })
          : pathname === "/oauth/token"
            ? Response.json({ error: "temporarily_unavailable",
                              error_description: "the doors are in maintenance" },
                            { status: 503 })
            : real(url, init);
      };
    });
    await nextOpened(app);
    await page.getByRole("button", { name: "Open TinyAssets" }).click();
    const main = await shown("TinyAssets refused the sign-in: the doors are in maintenance.",
                             page);
    assert.match(main, /Sign out/);
    assert.equal(readFileSync(file, "utf8"), before);
    await app.evaluate(({ net }) => {
      net.fetch = globalThis.realFetch;
    });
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
    await restart();
    assert.match(await shown("TinyAssets refused the sign-in", page),
                 /Sign in to use TinyAssets/);
    assert.equal(existsSync(file), false);
  });
});
