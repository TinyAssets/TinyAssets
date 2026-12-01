// The desktop window's page (`app/page/window.js`) on views the app's own end-to-end test
// (`app.e2e.mjs`) never reaches, as no CI runner has a protected install: this computer's
// protected copy's key, shown while it pairs and while a pairing from before the install waits
// to move to it (`device-root-install.md` §12), for the owner to match on the approval page.
// The page and preload are the app's; the view is the test's (`window-fixture.cjs`).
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
