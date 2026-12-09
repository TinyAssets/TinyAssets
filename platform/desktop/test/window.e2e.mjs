// The desktop window's page (`app/page/window.js`) on views the app's own end-to-end test
// (`app.e2e.mjs`) never reaches, as no CI runner has a protected install: this computer's
// protected copy's key, shown while it pairs and while a pairing from before the install waits
// to move to it (`device-root-install.md` §12), for the owner to match on the approval page;
// and each engine's install as it stands, with its Install button (`untangle/device-install`),
// and its vendor sign-in, with Sign in, the sign-in page's button, the paste box and Sign out
// (`untangle/device-signin`), which the app shows only for its real records: their installs
// and sign-ins are the package check's (`engines.mjs`). The page and preload are the app's;
// the view is the test's (`window-fixture.cjs`).
//
// Run: `npm run test:app` in platform/desktop.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

import { installed } from "../../ci/deps.ts";
import { helperFingerprintFile } from "../../contract/src/device.ts";

installed();
const HERE = dirname(fileURLToPath(import.meta.url));
const USER_DATA = mkdtempSync(join(tmpdir(), "ta-window-"));
const ENV = Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => !/proxy|^NODE_OPTIONS$/i.test(name)));
const KEY = { fingerprint: "ABCD-EFGH-IJKL-MNOP", file: helperFingerprintFile("linux") };
const SIGNED_IN = { kind: "signed-in", kept: true, said: null, account: null, runs: null };

let app;
let page;

before(async () => {
  app = await electron.launch({ env: ENV, args: [
    "--no-sandbox", "--ozone-platform=headless", "--disable-gpu", `--user-data-dir=${USER_DATA}`,
    join(HERE, "window-fixture.cjs")] });
  page = await app.firstWindow();
});

after(async () => {
  await app?.close();
  rmSync(USER_DATA, { recursive: true, force: true });
});

/** The page's section for this computer, once it has painted `device`, which shows `mark`. */
async function shown(device, mark) {
  await app.evaluate(({ BrowserWindow }, view) => {
    globalThis.view = view;
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:changed");
  }, { ...SIGNED_IN, device });
  const section = page.locator("section", { hasText: mark });
  await section.waitFor();
  return section.innerText();
}

/** The words that show the key, and where to read it that this app can't change. */
function showsTheKey(text) {
  assert.ok(text.includes(`This computer's protected copy of TinyAssets has the key ${
    KEY.fingerprint}. TinyAssets shows the key it was asked with beside the code: approve only ${
    ""}if the two are the same.`), text);
  assert.ok(text.includes(`This window is only as sound as this app's own files, until ${
    ""}TinyAssets installs from its signed releases, so read the key there too: cat ${
    KEY.file}, a file only an administrator can write.`), text);
}

test("while it pairs, the window shows the protected copy's key and its root-owned file",
     async () => {
  showsTheKey(await shown({ state: "pairing", user_code: "WXYZ-1234",
                            verification_uri: "https://tinyassets.io/device",
                            protectedKey: KEY }, "WXYZ-1234"));
});

test("a pairing waiting to move to the protected copy shows its key the same", async () => {
  const text = await shown({ state: "unpaired", keychain: true, said: null, replacing: "Laptop",
                             protectedKey: KEY }, "(Laptop)");
  assert.match(text, /Move this computer's pairing \(Laptop\)/);
  showsTheKey(text);
});

test("with no protected copy, no key is shown", async () => {
  const text = await shown({ state: "pairing", user_code: "WXYZ-5678",
                             verification_uri: "https://tinyassets.io/device",
                             protectedKey: null }, "WXYZ-5678");
  assert.match(text, /WXYZ-5678/);
  assert.doesNotMatch(text, /has the key/);
});

test("each engine shows how it stands here, and Install asks the app for that one", async () => {
  await app.evaluate(({ BrowserWindow }, view) => {
    globalThis.view = view;
    globalThis.asks = [];
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:changed");
  }, { ...SIGNED_IN, device: { state: "pairing", user_code: "WXYZ-9012",
                               verification_uri: "https://tinyassets.io/device",
                               protectedKey: null },
       engines: [
         { engine: "claude-code", name: "Claude Code", version: "2.1.309", state: "missing" },
         { engine: "codex", name: "Codex", version: "0.1.0", state: "outdated" },
         { engine: "gemini", name: "Gemini CLI", version: "0.2.0", state: "installing",
           done: 3, of: 12 },
         { engine: "pi", name: "pi", version: "0.3.0", state: "failed",
           said: "pi's lock is not its record's (lock_sha256)" }] });
  const section = page.locator("section", { hasText: "Engines" });
  await section.waitFor();
  const text = await section.innerText();
  assert.match(text, /Claude Code Not installed here\./);
  assert.match(text, /Codex Another version is installed here: update it to 0\.1\.0\./);
  assert.match(text, /Gemini CLI Installing… 3 of 12 packages\./);
  assert.match(text, /pi Not installed: pi's lock is not its record's \(lock_sha256\)/);
  // One installing has no button: it is not started twice.
  assert.equal(await section.getByRole("button", { name: /Gemini CLI/ }).count(), 0);
  // The fixture's window is never shown, so it scrolls to no button below its fold: each is
  // clicked as the page's own click event, which runs the button's handler all the same.
  await section.getByRole("button", { name: "Install Claude Code" }).dispatchEvent("click");
  await section.getByRole("button", { name: "Update Codex" }).dispatchEvent("click");
  assert.deepEqual(await asked(2), [["engine-install", "claude-code"],
                                     ["engine-install", "codex"]]);
});

/** The first `count` asks the page made of the app, once it has made them. */
async function asked(count) {
  const asks = () => app.evaluate(() => globalThis.asks);
  for (const deadline = Date.now() + 10_000; (await asks()).length < count;) {
    assert.ok(Date.now() < deadline, `the app was not asked ${count} times`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return (await asks()).slice(0, count);
}

/** The Engines section once it shows `mark`, painted on `engines` and the `signin` report. */
async function engineSection(engines, signin, mark) {
  await app.evaluate(({ BrowserWindow }, view) => {
    globalThis.view = view;
    globalThis.asks = [];
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:changed");
  }, { ...SIGNED_IN, device: { state: "pairing", user_code: "WXYZ-7890",
                               verification_uri: "https://tinyassets.io/device",
                               protectedKey: null },
       engines, signin });
  const section = page.locator("section", { hasText: mark });
  await section.waitFor();
  return section;
}

const CLAUDE = Object.freeze({ engine: "claude-code", name: "Claude Code", version: "2.1.309",
                               state: "installed" });

test("an installed engine that signs in here offers Sign in, or Sign out once signed in; " +
     "one that does not, neither", async () => {
  const out = await engineSection(
    [{ ...CLAUDE, signed_in: false },
     { engine: "pi", name: "pi", version: "0.3.0", state: "installed", signed_in: null }],
    null, "Not signed in to Claude Code here.");
  assert.equal(await out.getByRole("button", { name: /pi/ }).count(), 0);
  await out.getByRole("button", { name: "Sign in to Claude Code" }).dispatchEvent("click");
  assert.deepEqual(await asked(1), [["engine-login", "claude-code"]]);
  const signedIn = await engineSection([{ ...CLAUDE, signed_in: true }], null,
                                       "Signed in to Claude Code here.");
  await signedIn.getByRole("button", { name: "Sign out of Claude Code" })
    .dispatchEvent("click");
  assert.deepEqual(await asked(1), [["engine-logout", "claude-code"]]);
});

test("a sign-in waiting on the owner offers its page, the paste box and Cancel, and no " +
     "other sign-in", async () => {
  const report = { engine: "claude-code", state: "open", url: "https://claude.com/cai/x",
                   code: null, accepts_code: true, reason: null, said: null };
  const section = await engineSection(
    [{ ...CLAUDE, signed_in: false },
     { engine: "codex", name: "Codex", version: "0.166.0", state: "installed",
       signed_in: false }], report, "Sign in on the page your browser opened.");
  // Another engine's Sign in waits for this one's end.
  assert.equal(await section.getByRole("button", { name: "Sign in to Codex" }).count(), 0);
  await section.getByRole("button", { name: "Open the sign-in page" }).dispatchEvent("click");
  await section.getByRole("textbox").fill("a-test-code");
  await section.getByRole("button", { name: "Send the code" }).dispatchEvent("click");
  await section.getByRole("button", { name: "Cancel the sign-in" }).dispatchEvent("click");
  assert.deepEqual(await asked(3), [["signin-page"],
                                    ["engine-code", "claude-code", "a-test-code"],
                                    ["engine-cancel"]]);
});

test("a sign-in that ended short says how, and offers Sign in again", async () => {
  const report = { engine: "claude-code", state: "refused", url: null, code: null,
                   accepts_code: true, reason: "url",
                   said: "it showed a link that is not the vendor's own sign-in page" };
  const section = await engineSection([{ ...CLAUDE, signed_in: false }], report,
                                      "The last sign-in was stopped");
  assert.ok((await section.innerText()).includes("The last sign-in was stopped: it showed a " +
                                                  "link that is not the vendor's own sign-in " +
                                                  "page."));
  assert.equal(await section.getByRole("button", { name: "Sign in to Claude Code" }).count(),
               1);
});

test("an engine installed as its record pins it shows its version, with no button", async () => {
  await app.evaluate(({ BrowserWindow }, view) => {
    globalThis.view = view;
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:changed");
  }, { ...SIGNED_IN, device: { state: "pairing", user_code: "WXYZ-3456",
                               verification_uri: "https://tinyassets.io/device",
                               protectedKey: null },
       engines: [{ engine: "pi", name: "pi", version: "0.3.0", state: "installed" }] });
  const section = page.locator("section", { hasText: "Installed (version 0.3.0)." });
  await section.waitFor();
  assert.equal(await section.getByRole("button").count(), 0);
});
