// The desktop window's page (`app/page/window.js`) on views the app's own end-to-end test
// (`app.e2e.mjs`) never reaches, as no CI runner has a protected install: this computer's
// protected copy's key, shown while it pairs and while a pairing from before the install waits
// to move to it (`device-root-install.md` §12), for the owner to match on the approval page;
// and each engine's install as it stands, with its Install button (`untangle/device-install`),
// and its vendor sign-in, with Sign in, the sign-in page's button, the paste box and Sign out
// (`untangle/device-signin`), which the app shows only for its real records: their installs
// and sign-ins are the package check's (`engines.mjs`); and the same sign-in on the protected
// copy's runner, with no Install (`untangle/device-install-helper-signin`). The page and
// preload are the app's; the view is the test's (`window-fixture.cjs`). Last, the owner's runs at once
// (`untangle/device-capacity`), which the app's paired window alone shows: set in the window,
// kept in the app's data across a restart, and shown and handed to the runner each time, by
// the app's own setting (`app/capacity.ts`, on the test keychain, `keychain.cjs`) and runner
// host (`app/runner-host.ts`), its runner a stand-in that writes down each message it gets;
// and the owner's keep awake (`untangle/desktop-keep-awake`) the same way (`app/awake.ts`),
// its words, and the system's hold (`powerSaveBlocker`, recorded by the fixture) asked only
// while it is on and the stand-in says a run is going, let go at the last one's end; the
// folders the owner grants (`untangle/desktop-folders`, `app/folders.ts`), each picked in the
// system's folder picker (the fixture's stand-in), one TinyAssets' own data holds refused and
// said, kept across a restart, handed to the runner at each change and withdrawn; and its
// Quit TinyAssets, the app's own quit (`app/lifecycle.ts`), asking first while a run is going.
//
// Run: `npm run test:app` in platform/desktop.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { _electron as electron } from "playwright";

import { installed } from "../../ci/deps.ts";
import { RUNS_CEILING } from "../../contract/src/control.ts";
import { helperFingerprintFile } from "../../contract/src/device.ts";

installed();
const HERE = dirname(fileURLToPath(import.meta.url));
const USER_DATA = mkdtempSync(join(tmpdir(), "ta-window-"));
const ENV = Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => !/proxy|^NODE_OPTIONS$/i.test(name)));
const KEY = { fingerprint: "ABCD-EFGH-IJKL-MNOP", file: helperFingerprintFile("linux") };
const SIGNED_IN = { kind: "signed-in", kept: true, said: null, account: null, runs: null,
                    installs: true };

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

/**
 * The Engines section once it shows `mark`, painted on `engines` and the `signin` report, the
 * app's own runner's unless `installs` is false (the protected copy's helper's).
 */
async function engineSection(engines, signin, mark, installs = true) {
  await app.evaluate(({ BrowserWindow }, view) => {
    globalThis.view = view;
    globalThis.asks = [];
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:changed");
  }, { ...SIGNED_IN, device: { state: "pairing", user_code: "WXYZ-7890",
                               verification_uri: "https://tinyassets.io/device",
                               protectedKey: null },
       engines, signin, installs });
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

test("a sign-out going is shown waiting, with no other sign-in or sign-out, nor Cancel",
     async () => {
  const report = { engine: "claude-code", state: "signing_out", url: null, code: null,
                   accepts_code: true, reason: null, said: null };
  const section = await engineSection(
    [{ ...CLAUDE, signed_in: true },
     { engine: "codex", name: "Codex", version: "0.166.0", state: "installed",
       signed_in: false }], report, "Signing out of Claude Code…");
  assert.equal(await section.getByRole("button").count(), 0);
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

test("the protected copy's runner's engines offer the same sign-in, and no Install", async () => {
  const section = await engineSection(
    [{ ...CLAUDE, signed_in: false },
     { engine: "codex", name: "Codex", version: "0.166.0", state: "outdated", signed_in: false },
     { engine: "pi", name: "pi", version: "0.3.0", state: "missing", signed_in: null }],
    null, "Not signed in to Claude Code here.", false);
  assert.match(await section.innerText(), /pi Not installed here\./);
  assert.equal(await section.getByRole("button", { name: /^(Install|Update) / }).count(), 0);
  await section.getByRole("button", { name: "Sign in to Claude Code" }).dispatchEvent("click");
  assert.deepEqual(await asked(1), [["engine-login", "claude-code"]]);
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

/** The runs-at-once launches' own `userData`, kept across their restart, and their runner. */
const RUNS_DATA = mkdtempSync(join(tmpdir(), "ta-window-runs-"));
/** The keep-awake launches' own `userData`, kept across their restart. */
const AWAKE_DATA = mkdtempSync(join(tmpdir(), "ta-window-awake-"));
const QUIT_DATA = mkdtempSync(join(tmpdir(), "ta-window-quit-"));
/** The folders launches' own `userData`, kept across their restart, and the folder granted. */
const FOLDERS_DATA = mkdtempSync(join(tmpdir(), "ta-window-folders-"));
const GRANTED = realpathSync(mkdtempSync(join(tmpdir(), "ta-window-granted-")));
const RUNNER = mkdtempSync(join(tmpdir(), "ta-window-runner-"));
/** Each message the stand-in runner got, a line each. */
const SAW = join(RUNNER, "saw.jsonl");
/**
 * The stand-in runner, its SHA-256 beside it, as the app's host checks a bundle: it writes down
 * each message it gets, says it holds the runs a `runs` message down names, as a runner says it
 * at each launch and each end, and exits at its `stop`, as a runner does once its runs end.
 */
const STAND_IN = join(RUNNER, "stand-in.mjs");
writeFileSync(STAND_IN, `import { appendFileSync } from "node:fs";
process.parentPort.on("message", (event) => {
  appendFileSync(${JSON.stringify(SAW)}, JSON.stringify(event.data) + "\\n");
  if (event.data.type === "runs") {
    process.parentPort.postMessage({ type: "runs", live: event.data.live });
  } else if (event.data.type === "stop") {
    process.exit(0);
  }
});
`);
writeFileSync(`${STAND_IN}.sha256`,
              createHash("sha256").update(readFileSync(STAND_IN)).digest("hex"));
after(() => {
  for (const dir of [RUNS_DATA, AWAKE_DATA, QUIT_DATA, FOLDERS_DATA, GRANTED, RUNNER]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * The window with the app's own runs at once, keep awake and runner host, on `data`, paired.
 */
async function runsWindow(data = RUNS_DATA) {
  const launched = await electron.launch({
    env: { ...ENV, KEYCHAIN_SEAL: "test-keychain:", KEYCHAIN_ROTATED: "test-keychain-rotated:",
           WINDOW_RUNNER: STAND_IN },
    args: ["--no-sandbox", "--ozone-platform=headless", "--disable-gpu",
           `--user-data-dir=${data}`, "-r", join(HERE, "keychain.cjs"),
           join(HERE, "window-fixture.cjs")] });
  const shownPage = await launched.firstWindow();
  await launched.evaluate(({ BrowserWindow }, view) => {
    globalThis.view = view;
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:changed");
  }, { ...SIGNED_IN, device: { state: "paired", name: "Laptop", link: { kind: "online" },
                               install: "proven", kept: true, mine: true } });
  const section = shownPage.locator("section", { hasText: "Paired as Laptop." });
  await section.waitFor();
  return { launched, section };
}

/** The messages the runner got, once one of them is `wanted`. */
async function handed(wanted) {
  const got = () => existsSync(SAW)
    ? readFileSync(SAW, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
  for (const deadline = Date.now() + 10_000; !got().some(wanted);) {
    assert.ok(Date.now() < deadline, `the runner was not handed what was wanted: ${
      JSON.stringify(got())}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return got();
}

/**
 * `section` once it shows `text`, in its rendered text (`innerText`, which leaves out what is
 * not rendered), in an element the page renders: not `display: none`, not hidden, under no
 * `hidden`. Not Playwright's visible, which needs a box of some size: this fixture's window
 * is never shown (above): its viewport is 1 px wide, so each paragraph's box is 0 wide.
 */
async function shows(section, text) {
  for (const deadline = Date.now() + 10_000; !(await section.innerText()).includes(text);) {
    assert.ok(Date.now() < deadline, `the window did not show: ${text}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const rendered = await section.getByText(text, { exact: false }).evaluate((element) => {
    const style = getComputedStyle(element);
    return { display: style.display, visibility: style.visibility,
             hidden: element.closest("[hidden]") !== null };
  });
  assert.ok(rendered.display !== "none" && rendered.visibility === "visible"
    && !rendered.hidden, JSON.stringify(rendered));
}

const opened = (capacity) => (message) => message.type === "open"
  && message.capacity === capacity;
const changed = (capacity) => (message) => message.type === "capacity"
  && message.capacity === capacity;

test("the owner's runs at once is set in the window, refused there off its range, kept " +
     "across a restart, and shown and handed to the runner each time; off is no limit",
     async () => {
  let { launched, section } = await runsWindow();
  try {
    assert.ok((await section.innerText()).includes("Runs at once: Off. This computer takes " +
      `as many of your runs at once as TinyAssets allows (${RUNS_CEILING}).`));
    await handed(opened(null));
    const box = () => section.getByRole("spinbutton", { name: "Runs at once" });
    const set = () => section.getByRole("button", { name: "Set runs at once" })
      .dispatchEvent("click");
    await box().fill("0");
    await set();
    await shows(section, `Runs at once is Off, or a whole number from 1 to ${RUNS_CEILING}.`);
    assert.deepEqual(await launched.evaluate(() => globalThis.asks), []);
    await box().fill("3");
    await set();
    await shows(section, "Runs at once: 3. This computer takes at most 3 of your runs at once.");
    assert.deepEqual(await launched.evaluate(() => globalThis.asks), [["capacity", 3]]);
    await handed(changed(3));
  } finally {
    await launched.close();
  }
  rmSync(SAW, { force: true });
  ({ launched, section } = await runsWindow());
  try {
    await shows(section, "Runs at once: 3. This computer takes at most 3 of your runs at once.");
    await handed(opened(3));
    await section.getByRole("button", { name: "Turn runs at once off" }).dispatchEvent("click");
    await shows(section, "Runs at once: Off.");
    await handed(changed(null));
  } finally {
    await launched.close();
  }
});

/** What keep awake asked of the system, once it has asked `count` holds and lets-go. */
async function blocked(launched, count) {
  const asked = () => launched.evaluate(() => globalThis.blocked);
  for (const deadline = Date.now() + 10_000; (await asked()).length < count;) {
    assert.ok(Date.now() < deadline, `keep awake did not ask ${count} times: ${
      JSON.stringify(await asked())}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return await asked();
}

/** The runner says it holds `live` runs, as it says it at a launch or an end. */
const holding = (launched, live) => launched.evaluate((_electron, count) =>
  globalThis.host.askRunner({ type: "runs", live: count }), live);

const OFF = "Keep this computer awake: Off. It may sleep on its own during a run, and the run " +
  "waits until it wakes.";
const ON = "Keep this computer awake: On. While a run is going here, TinyAssets asks this " +
  "computer not to sleep on its own.";
const ASKS_ONLY = "The screen can still turn off. Closing a laptop's lid, choosing Sleep, or a " +
  "low battery still puts it to sleep; the run then waits, and goes on when it wakes.";
const CLOSING = "Closing this window keeps TinyAssets running, so your runs here go on. Open " +
  "TinyAssets again to come back, or quit it below, or from its icon in the menu bar or tray " +
  "where your desktop shows one.";

test("keep awake is off by default, turned on in the window and kept across a restart, and " +
     "holds this computer awake only while a run is going here", async () => {
  let { launched, section } = await runsWindow(AWAKE_DATA);
  try {
    for (const words of [OFF, ASKS_ONLY, CLOSING]) {
      await shows(section, words);
    }
    // A run going with keep awake off: nothing held.
    await holding(launched, 1);
    await section.getByRole("button", { name: "Keep awake during runs" }).dispatchEvent("click");
    await shows(section, "Asking this computer to stay awake: 1 run is going here.");
    assert.deepEqual(await blocked(launched, 1), [["start", "prevent-app-suspension"]]);
    await holding(launched, 2);
    await shows(section, "Asking this computer to stay awake: 2 runs are going here.");
    await holding(launched, 0);
    await shows(section, ON);
    assert.deepEqual(await blocked(launched, 2), [["start", "prevent-app-suspension"],
                                                  ["stop"]]);
    assert.deepEqual(await launched.evaluate(() => globalThis.asks), [["keep-awake", true]]);
  } finally {
    await launched.close();
  }
  ({ launched, section } = await runsWindow(AWAKE_DATA));
  try {
    await shows(section, ON);
    await holding(launched, 1);
    assert.deepEqual(await blocked(launched, 1), [["start", "prevent-app-suspension"]]);
    await section.getByRole("button", { name: "Turn keep awake off" }).dispatchEvent("click");
    await shows(section, OFF);
    assert.deepEqual(await blocked(launched, 2), [["start", "prevent-app-suspension"],
                                                  ["stop"]]);
  } finally {
    await launched.close();
  }
});

/** The owner's pick in the system's folder picker, as the fixture's stand-in answers it. */
const picking = (launched, folder) => launched.evaluate((_electron, picked) => {
  globalThis.picked = picked;
}, folder);
const folders = (granted) => (message) => message.type === "folders"
  && JSON.stringify(message.folders) === JSON.stringify(granted);

test("a folder is granted only as the owner picks it, one TinyAssets' own data holds refused " +
     "and said, kept across a restart, handed to the runner at each change, and withdrawn",
     async () => {
  let { launched, section } = await runsWindow(FOLDERS_DATA);
  try {
    await shows(section, "Folders granted to your agents here: none.");
    await shows(section, "they are never synced to TinyAssets or counted in your storage.");
    const grant = () => section.getByRole("button", { name: "Grant a folder…" })
      .dispatchEvent("click");
    // Cancelled in the picker: nothing granted.
    await grant();
    // TinyAssets' own data: refused, its words said, and nothing granted.
    const own = join(realpathSync(FOLDERS_DATA), "own");
    mkdirSync(own);
    await picking(launched, own);
    await grant();
    // Said above every section, as each failure of the owner's acts is.
    await shows((await launched.firstWindow()).locator("#main"),
                `${own} was not granted. It holds TinyAssets' own files on this computer, ` +
                "which no run may change.");
    await picking(launched, GRANTED);
    await grant();
    await shows(section, GRANTED);
    await handed(folders([GRANTED]));
    assert.deepEqual(await launched.evaluate(() => globalThis.asks),
                     [["pick"], ["pick"], ["pick"]]);
  } finally {
    await launched.close();
  }
  rmSync(SAW, { force: true });
  ({ launched, section } = await runsWindow(FOLDERS_DATA));
  try {
    await shows(section, GRANTED);
    await handed((message) => message.type === "open"
      && JSON.stringify(message.folders) === JSON.stringify([GRANTED]));
    await section.getByRole("button", { name: "Withdraw" }).dispatchEvent("click");
    await shows(section, "Folders granted to your agents here: none.");
    await handed(folders([]));
  } finally {
    await launched.close();
  }
});

test("Quit TinyAssets in the window quits the app, asking first while a run is going here, " +
     "and stays at Keep running", { timeout: 60_000 }, async () => {
  const { launched, section } = await runsWindow(QUIT_DATA);
  let quitWith;
  const exited = new Promise((resolve) => launched.process().once("exit", (code, signal) => {
    quitWith = code ?? signal;
    resolve(code);
  }));
  /** After `error` from the app: thrown while it runs on; nothing once it has quit (5 s). */
  const unlessQuit = async (error) => {
    const timer = new Promise((resolve) => setTimeout(resolve, 5_000, "running"));
    if (await Promise.race([exited, timer]) === "running") {
      throw error;
    }
  };
  // A quit it asks for may close the page before the click returns, so the exit is the proof.
  const quit = () => section.getByRole("button", { name: "Quit TinyAssets" })
    .dispatchEvent("click").catch(unlessQuit);
  const questions = async (count) => {
    for (const deadline = Date.now() + 10_000; ;) {
      const asked = await launched.evaluate(() => globalThis.questions).catch(unlessQuit);
      assert.equal(quitWith, undefined, `the app quit (${quitWith}) with no question asked`);
      if (asked.length >= count) {
        return asked;
      }
      assert.ok(Date.now() < deadline, `no question asked: ${JSON.stringify(asked)}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  try {
    await shows(section, CLOSING);
    await launched.evaluate(() => {
      globalThis.answer = 0;
    });
    await holding(launched, 1);
    for (const deadline = Date.now() + 10_000;
      await launched.evaluate(() => globalThis.host.live) !== 1;) {
      assert.ok(Date.now() < deadline, "the host did not count the run");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await quit();
    assert.deepEqual(await questions(1), ["A run is going on this computer."]);
    // Keep running: the app and its window stay.
    await shows(section, CLOSING);
    assert.equal(launched.process().exitCode, null);
    await launched.evaluate(() => {
      globalThis.answer = 1;
    });
    // Quit and stop it: with the run still counted, the app quits only through that answer.
    await quit();
    assert.equal(await exited, 0);
  } finally {
    if (quitWith === undefined) {
      // Its question answered Quit and stop it, so a run still counted never holds the close.
      await launched.evaluate(() => {
        globalThis.answer = 1;
      });
      await launched.close();
    }
  }
});
