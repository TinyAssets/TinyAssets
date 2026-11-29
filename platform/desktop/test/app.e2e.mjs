// The desktop app end to end: the real app (`app/main.ts`) in Electron, through Playwright,
// signing in at the real doors in workerd (`doors/test/e2e-doors.mjs`) through the owner's
// own browser, which a second Electron process stands in for (`browser.cjs`). Both believe they
// talk to the doors' origin: their resolvers send our hosts to the local workerd
// (`--host-resolver-rules`), and nothing else resolves but the loopback the app listens on.
// The app's "open in the browser" is the one call the test takes over in its main process
// (`shell.openExternal`), so the address it opens is handed to the stand-in browser.
//
// The computer has no keychain (`--password-store=basic`, Chromium's fixed key, as on a Linux
// desktop with no keyring), so the app keeps no sign-in and says so. Electron runs with no
// display (`--ozone-platform=headless`) and without Chromium's OS sandbox (`--no-sandbox`),
// which a CI runner's user namespaces and a root user refuse; the window's own renderer
// sandbox (`sandbox: true`) is unchanged.
//
// Run: `npm run test:app` in platform/desktop. Electron fetches its binary at its first launch.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

import { installed } from "../../ci/deps.ts";
import {
  APP_RESOURCE, DESKTOP_CLIENT, HOST, ORIGIN,
} from "../../contract/src/identity.ts";
import { HAND_OFF_HOSTS, startDoors } from "../../doors/test/e2e-doors.mjs";

installed();
const HERE = dirname(fileURLToPath(import.meta.url));
const WHO = `user_${randomBytes(16).toString("hex")}`;
const USER_DATA = mkdtempSync(join(tmpdir(), "ta-desktop-"));

let mf;
let desktop;
let window;
let browser;
let tab;

/** Electron's switches for both processes: our hosts to workerd, no display, no OS sandbox. */
function switches(port) {
  const local = [HOST, ...HAND_OFF_HOSTS].map((host) => `MAP ${host}:443 127.0.0.1:${port}`);
  return ["--no-sandbox", "--ozone-platform=headless", "--disable-gpu", "--no-proxy-server",
          // workerd's self-signed certificate stands in for the public one.
          "--ignore-certificate-errors",
          `--host-resolver-rules=${local.join(", ")}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`];
}

/**
 * The next address the app asks the system to open, once it asks: the app's own
 * `shell.openExternal`, taken over in its main process for that one call.
 */
async function nextOpened() {
  await desktop.evaluate(({ shell }) => {
    globalThis.opened = new Promise((resolve) => {
      shell.openExternal = async (url) => resolve(url);
    });
  });
  return { url: () => desktop.evaluate(() => globalThis.opened) };
}

/** The text of the loopback page the owner's browser landed on. */
async function landed() {
  await tab.waitForURL(/^http:\/\/127\.0\.0\.1:/);
  return await tab.evaluate(() => document.body.innerText.trim());
}

/** The window's main text, once `text` is in it. */
async function shown(text) {
  await window.getByText(text).first().waitFor();
  return await window.locator("main").innerText();
}

before(async () => {
  mf = await startDoors(WHO);
  const port = new URL(await mf.ready).port;
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/proxy|^NODE_OPTIONS$/i.test(name)));
  desktop = await electron.launch({ env, args: [
    ...switches(port), "--password-store=basic", `--user-data-dir=${USER_DATA}`,
    join(HERE, "..", "app", "main.ts")] });
  window = await desktop.firstWindow();
  browser = await electron.launch({ env, args: [...switches(port), join(HERE, "browser.cjs")] });
  tab = await browser.firstWindow();
}, { timeout: 300_000 });

after(async () => {
  await desktop?.close();
  await browser?.close();
  await mf?.dispose();
  rmSync(USER_DATA, { recursive: true, force: true });
});

test("the owner signs in in their own browser, and the window shows their plan and runs",
     { timeout: 120_000 }, async () => {
  assert.match(await shown("Sign in to use TinyAssets"), /Signing in opens your browser\./);
  const opened = await nextOpened();
  await window.getByRole("button", { name: "Sign in" }).click();
  await shown("Finish signing in in your browser.");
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
  await shown("Finish signing in in your browser.");

  await tab.goto(asked.href);
  assert.equal(await landed(),
               "You are signed in to TinyAssets on this computer. You can close this tab.");
  const main = await shown("Your plan: Free");
  assert.match(main, /Sandboxes at once: 5\./);
  assert.match(main, /Storage: .+ used of .+\./);
  assert.match(main, /Recent runs\s+No runs yet\./);
  // No keychain: nothing of the sign-in is written, and the window says so.
  assert.match(main, /you will sign in again each time you open the app/);
  assert.equal(existsSync(join(USER_DATA, "signin.bin")), false);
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
  const opened = await nextOpened();
  await window.getByRole("button", { name: "Open TinyAssets" }).click();
  assert.equal(await opened.url(), APP_RESOURCE);
});

test("signing out ends the sign-in, and the window asks for one again", async () => {
  await window.getByRole("button", { name: "Sign out" }).click();
  await shown("Sign in to use TinyAssets");
});

test("a sign-in refused in the browser says why, in the doors' words, and one cancelled " +
     "stops listening", { timeout: 60_000 }, async () => {
  let opened = await nextOpened();
  await window.getByRole("button", { name: "Sign in" }).click();
  let asked = new URL(await opened.url());
  const back = new URL(asked.searchParams.get("redirect_uri"));
  back.search = new URLSearchParams({ state: asked.searchParams.get("state"),
                                      error: "access_denied",
                                      error_description: "the owner said no" }).toString();
  await tab.goto(back.href);
  assert.match(await landed(), /^The sign-in did not finish: the owner said no\./);
  await shown("The sign-in did not finish: the owner said no.");

  opened = await nextOpened();
  await window.getByRole("button", { name: "Sign in" }).click();
  asked = new URL(await opened.url());
  await window.getByRole("button", { name: "Cancel" }).click();
  await shown("The sign-in was cancelled.");
  await assert.rejects(fetch(asked.searchParams.get("redirect_uri")));
});

// Last: Playwright then waits on the page's refused navigation, so the URL is read from the
// app's own main process.
test("the window never leaves the app's own page", async () => {
  const page = window.url();
  await window.evaluate(() => {
    location.href = "https://example.com/";
  });
  const now = await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getURL());
  assert.equal(now, page);
});
