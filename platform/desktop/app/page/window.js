// The desktop window's page: what the app's main process says the owner's sign-in, state and
// this computer's pairing are (`window.ts` `View`), shown read-only, and the owner's acts. It
// holds no token and reaches nothing but the preload's calls; every value is set as text.
"use strict";

const main = document.getElementById("main");

/** An element of `tag` with `props` and `children` (text or elements, nested, none null). */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name === "onclick") {
      el.addEventListener("click", value);
    } else {
      el.setAttribute(name, value);
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined) {
      el.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
  }
  return el;
}

/** Bytes, in plain units. */
function bytes(n) {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let value = n;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return unit === 0 ? `${value} bytes` : `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function act(label, call, quiet = false) {
  return h("button", { type: "button", class: quiet ? "quiet" : "", onclick: async () => {
    await call();
    await render();
  } }, label);
}

/** Where a computer with no keychain stands: said plainly, beside the sign-in. */
function keptNote(view) {
  return view.kept ? null : h("p", { class: "muted" },
    "This computer has no keychain TinyAssets can use, so you will sign in again each time " +
    "you open the app.");
}

function said(view) {
  return view.said === null ? null : h("p", { class: "bad", role: "alert" }, view.said);
}

function plan(account) {
  const mine = account.tiers?.[account.tier] ?? null;
  const used = account.usage.chunk_bytes + account.usage.inline_bytes;
  return h("section", {},
    h("h2", {}, `Your plan: ${account.tier === "paid" ? "Paid" : "Free"}`),
    mine === null ? h("p", { class: "bad" }, "The plan numbers cannot be read right now.")
      : [h("p", {}, `Sandboxes at once: ${mine.sandboxes}.`),
         h("p", {}, `Storage: ${bytes(used)} used of ${bytes(mine.storage_bytes)}.`)]);
}

function runs({ runs: rows }) {
  return h("section", {},
    h("h2", {}, "Recent runs"),
    rows.length === 0 ? h("p", { class: "muted" }, "No runs yet.")
      : h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Agent", "State", "Where", "Engine"]
          .map((title) => h("th", {}, title)))),
        h("tbody", {}, rows.map((run) => h("tr", {},
          h("td", {}, run.agent),
          h("td", {}, run.code === null ? run.state : `${run.state} (${run.code})`),
          h("td", {}, run.place),
          h("td", {}, run.engine)))))));
}

/**
 * Where a paired computer's link stands, in plain words (`link.ts` `LinkState`): a revoked
 * one is never shown paired, since the app forgets it then (`pairing.ts`).
 */
const LINK = Object.freeze({
  online: () => "Online: your agents can run here while it is on.",
  connecting: () => "Connecting…",
  offline: (link) => `Offline: ${link.said}. Trying again shortly.`,
});

/**
 * Why this computer's rules aren't held, by its install's state (`InstallState`): only a
 * proven protected copy holds them (`device-root-install.md` §9).
 */
const UNPROTECTED = Object.freeze({
  missing: "it has no protected copy of TinyAssets, which installs once from TinyAssets' " +
    "signed release, with an administrator's password.",
  tampered: "TinyAssets' protected copy here was changed after it was installed. Install it " +
    "again.",
  unprotected: "this computer lets any of your programs reach into TinyAssets' runner " +
    "(on Linux, its kernel's ptrace scope is 0; on a Mac, System Integrity Protection is " +
    "off), so an agent could change what it does.",
});

/**
 * This computer's protected copy's key as the owner checks it against the approval page
 * (`device-root-install.md` §12): its fingerprint as the helper says it, and its root-owned
 * file, which this app's own files can't change. Null where there is none.
 */
function keyShown(key) {
  return key === null ? null : [
    h("p", {}, "This computer's protected copy of TinyAssets has the key ",
      h("code", {}, key.fingerprint), ". TinyAssets shows the key it was asked with beside the " +
      "code: approve only if the two are the same."),
    h("p", { class: "muted" }, "This window is only as sound as this app's own files, until " +
      "TinyAssets installs from its signed releases, so read the key there too: ",
      h("code", {}, `cat ${key.file}`), ", a file only an administrator can write.")];
}

/** Why the last runs at once typed here was not sent, until the next one is. */
let capacityRefused = null;

/**
 * The owner's runs at once here (`capacity.ts` `RunsAtOnceView`): the value in force, Off or
 * a number, and the owner's Set and Turn off. A number off its range (`most`, the platform's
 * ceiling) is refused here, and the app is not asked.
 */
function runsAtOnce(capacity) {
  const box = h("input", { type: "number", min: "1", max: String(capacity.most), step: "1",
                           required: "", "aria-label": "Runs at once",
                           value: capacity.value === null ? "" : String(capacity.value) });
  return h("div", { class: "capacity" },
    h("p", {}, capacity.value === null
      ? `Runs at once: Off. This computer takes as many of your runs at once as TinyAssets ` +
        `allows (${capacity.most}).`
      : `Runs at once: ${capacity.value}. This computer takes at most ${capacity.value} of ` +
        "your runs at once."),
    capacity.said === null ? null : h("p", { class: "bad", role: "alert" }, capacity.said),
    capacityRefused === null ? null : h("p", { class: "bad", role: "alert" }, capacityRefused),
    capacity.value === null || capacity.kept ? null : h("p", { class: "muted" },
      "This computer has not kept it, so it lasts until you quit the app."),
    h("p", {}, box,
      act("Set runs at once", async () => {
        capacityRefused = box.checkValidity() ? null
          : `Runs at once is Off, or a whole number from 1 to ${capacity.most}.`;
        if (capacityRefused === null) {
          await window.tinyassets.setCapacity(box.valueAsNumber);
        }
      }),
      capacity.value === null ? null
        : act("Turn runs at once off", () => window.tinyassets.setCapacity(null), true)));
}

/**
 * The owner's keep awake here (`awake.ts` `KeepAwakeView`): off, on, or on and asking this
 * computer to stay awake for the runs going here, what it cannot stop, and the owner's turning it
 * on or off. Where the runner does not say how many runs it holds (an older protected copy), the
 * window says so, and nothing is held for them.
 */
function keepAwake(awake) {
  const on = awake.value === true;
  return h("div", {},
    h("p", {}, !on
      ? "Keep this computer awake: Off. It may sleep on its own during a run, and the run " +
        "waits until it wakes."
      : awake.held
        ? `Asking this computer to stay awake: ${awake.live === 1 ? "1 run is"
          : `${awake.live} runs are`} going here.`
        : "Keep this computer awake: On. While a run is going here, TinyAssets asks this " +
          "computer not to sleep on its own."),
    h("p", { class: "muted" }, "The screen can still turn off. Closing a laptop's lid, " +
      "choosing Sleep, or a low battery still puts it to sleep; the run then waits, and goes on " +
      "when it wakes."),
    awake.said === null ? null : h("p", { class: "bad", role: "alert" }, awake.said),
    awake.live !== null ? null : h("p", { class: "bad" }, "The protected copy of TinyAssets on " +
      "this computer does not say when it runs agents, so it cannot be kept awake for them. " +
      "Update it."),
    !on || awake.kept ? null : h("p", { class: "muted" },
      "This computer has not kept it, so it lasts until you quit the app."),
    h("p", {}, on ? act("Turn keep awake off", () => window.tinyassets.setKeepAwake(null), true)
      : act("Keep awake during runs", () => window.tinyassets.setKeepAwake(true))));
}

/**
 * The folders of this computer the owner granted its runs (`folders.ts` `FoldersView`): each,
 * why a run would go without it now, its Withdraw, and Grant a folder, which opens the system's
 * own folder picker. The page names no path to grant: only the owner's pick there grants one.
 */
function grants(folders) {
  return h("div", { class: "folders" },
    h("p", {}, folders.folders.length === 0
      ? "Folders granted to your agents here: none. A run here reaches none of your folders " +
        "beyond your TinyAssets files."
      : "Folders granted to your agents here:"),
    folders.folders.map(({ folder, said: refused }) => h("div", { class: "folder" },
      h("p", {}, h("code", {}, folder), " ",
        act("Withdraw", () => window.tinyassets.withdrawFolder(folder), true)),
      refused === null ? null
        : h("p", { class: "bad" }, `A run here goes without it now: ${refused}`))),
    folders.said === null ? null : h("p", { class: "bad", role: "alert" }, folders.said),
    folders.value === null || folders.kept ? null : h("p", { class: "muted" },
      "This computer has not kept them, so they last until you quit the app."),
    h("p", {}, act("Grant a folder…", () => window.tinyassets.grantFolder())),
    h("p", { class: "muted" }, "A run here reads and writes each folder you grant, as you " +
      "would, so grant only folders you would let your agents change: what they write there, " +
      "your other programs may open or run. Every other folder of yours stays out of its " +
      "reach. A folder you withdraw is out " +
      "of reach from the next run; a run already going keeps the folders it started with. The " +
      "folders stay on this computer: they are never synced to TinyAssets or counted in your " +
      "storage."),
    h("p", { class: "muted" }, "On a Mac, the system may ask before a run reaches a folder " +
      "such as Documents, Desktop or Downloads, or refuse it until you allow TinyAssets in " +
      "System Settings, under Privacy & Security, Files and Folders."));
}

/** This computer's pairing: paired, being paired, or not, and the owner's acts on it. */
function computer({ device, capacity, awake, folders }, signedIn) {
  const title = h("h2", {}, "This computer");
  if (device.state === "pairing") {
    return h("section", {}, title,
      h("p", {}, "Approve this computer in TinyAssets, in the page your browser opened. It " +
        "shows the code ", h("code", {}, device.user_code), "."),
      h("p", { class: "muted" }, `If no page opened, go to ${device.verification_uri} and ` +
        "approve the code there."),
      keyShown(device.protectedKey),
      act("Cancel pairing", () => window.tinyassets.cancelPairing(), true));
  }
  if (device.state === "paired") {
    return h("section", {}, title,
      h("p", {}, `Paired as ${device.name}.`),
      h("p", { class: device.link.kind === "online" ? "good" : "muted" },
        LINK[device.link.kind](device.link)),
      h("p", {}, "Closing this window keeps TinyAssets running, so your runs here go on. Open " +
        "TinyAssets again to come back, or quit it below, or from its icon in the menu bar or " +
        "tray where your desktop shows one."),
      h("p", {}, act("Quit TinyAssets", () => window.tinyassets.quit(), true)),
      runsAtOnce(capacity),
      keepAwake(awake),
      grants(folders),
      h("p", { class: "muted" }, "A run here reaches your TinyAssets files, its engine's own " +
        "folder, the folders you grant it above and the network, and none of your other " +
        "folders: this computer's system keeps it there. Where it can't, this computer takes no " +
        "runs, and TinyAssets says why under Your computers."),
      device.install === "proven"
        ? h("p", { class: "muted" }, "Your agents run here as you: the rule and hook files " +
          "they use are files on this computer, which you, and an agent you let edit files or " +
          "run commands, can change. TinyAssets' own copy here is protected: no agent changes " +
          "it once it is installed. It was installed from this app's own files, so it is only " +
          "as sound as they were when you installed it, until TinyAssets installs from its " +
          "signed releases instead. Here your rules hold on file writes and shell " +
          "commands, and a run whose rule files change while it runs is stopped. A shell rule " +
          "is decided by the command line alone, so allowing a command allows whatever its " +
          "arguments or configuration then start. Runs with any rules or hooks go to your " +
          "sandbox instead where a Claude Code policy of this computer's own, or a Team or " +
          "Enterprise plan's, could switch them off.")
        : [device.runs
             ? h("p", { class: "muted" }, `Your rules aren't held on this computer: ${
                 UNPROTECTED[device.install] ?? UNPROTECTED.missing} So runs with rules or ` +
               "hooks go to your sandbox, and runs with neither still run here.")
             // The protected copy's helper starts no runner from a copy it can't prove.
             : h("p", { class: "muted" }, `This computer takes no runs now: ${
                 UNPROTECTED[device.install] ?? UNPROTECTED.missing} So your runs go to your ` +
               "sandbox."),
           device.installable
             ? [act("Install the protected copy", () => window.tinyassets.install()),
                h("p", { class: "muted" }, "This opens TinyAssets' release page in your " +
                  "browser. Download tinyassets-install there, and run it in a terminal from " +
                  "the folder it downloaded to: sudo sh tinyassets-install. It installs from " +
                  "TinyAssets' signed release, never from this app's own files.")]
             : null],
      device.kept ? null : h("p", { class: "muted" }, "Your keychain has not kept this " +
        "pairing yet, so quitting the app now would unpair this computer."),
      !signedIn ? h("p", { class: "muted" }, "To unpair it, sign in, or remove it in " +
          "TinyAssets under Your computers.")
        : device.mine ? act("Unpair", () => window.tinyassets.unpair(), true)
          : h("p", { class: "muted" }, "Checking that this computer is this account's."));
  }
  const said = device.said === null ? null : h("p", { class: "bad", role: "alert" }, device.said);
  // A pairing from before the protected install, which only a pairing of its helper's own
  // replaces (`device-root-install.md` §12): until the owner approves, this computer is idle.
  if (device.replacing !== null) {
    return h("section", {}, title, said,
      h("p", {}, `TinyAssets' protected copy is installed here. Move this computer's pairing ` +
        `(${device.replacing}) to it: approve it in TinyAssets, in the page your browser ` +
        "opens. Its earlier key, which a program here could have copied, stops working when " +
        "you approve. Until then this computer takes no runs."),
      keyShown(device.protectedKey),
      signedIn ? act("Move it to the protected copy", () => window.tinyassets.pair())
        : h("p", { class: "muted" }, "Sign in to move this computer to its protected copy."));
  }
  if (!signedIn) {
    return said === null ? null : h("section", {}, title, said);
  }
  return h("section", {}, title, said,
    device.keychain
      ? [h("p", {}, "Pair this computer to run your agents on it while it is on."),
         act("Pair this computer", () => window.tinyassets.pair())]
      : h("p", { class: "muted" }, "This computer has no keychain TinyAssets can keep its " +
          "key in, so it cannot be paired."));
}

/**
 * Each engine this computer's runner installs (`EngineRow`), by its state, and the owner's
 * Install where there is one to make: none while no runner runs here (unpaired), nor where the
 * protected copy's helper runs it, which installs its own (`installs` false).
 */
const ENGINE = Object.freeze({
  installed: (row) => [`Installed (version ${row.version}).`, null],
  outdated: (row) => [`Another version is installed here: update it to ${row.version}.`,
                      "Update"],
  missing: () => ["Not installed here.", "Install"],
  installing: (row) => [row.of === 0 ? "Installing…"
    : `Installing… ${row.done} of ${row.of} packages.`, null],
  failed: (row) => [`Not installed: ${row.said}`, "Install"],
});

/**
 * A sign-in's states while it waits (`SIGNIN_STATES`), and a sign-out's (`signing_out`), each
 * in plain words: while one waits, no other is offered (`runner/device.ts`, one at a time).
 */
const WAITING = Object.freeze({
  starting: () => "Starting the sign-in…",
  open: (report) => report.code === null
    ? "Sign in on the page your browser opened. If none opened, open it here."
    : `Sign in on the page your browser opened, with the code ${report.code}.`,
  code_sent: () => "Code sent. Finishing the sign-in…",
  signing_out: (_report, row) => `Signing out of ${row.name}…`,
});

/** How a sign-in ended, where the engine's own line does not say it already. */
const ENDED = Object.freeze({
  failed: () => "The last sign-in did not finish.",
  cancelled: () => "The last sign-in was cancelled.",
  expired: () => "The last sign-in's page expired before it finished.",
  refused: (report) => `The last sign-in was stopped: ${
    report.said ?? "it showed something a sign-in never shows"}.`,
});

/** The box a sign-in's code is pasted into, while its CLI waits for one, and its Send. */
function pasteBox(row) {
  const box = h("input", { type: "text", autocomplete: "off", spellcheck: "false",
                           "aria-label": `The code ${row.name}'s sign-in page showed` });
  return h("p", {}, "If the page shows a code, paste it here: ", box,
    act("Send the code", async () => {
      const code = box.value;
      box.value = "";
      await window.tinyassets.sendCode(row.engine, code);
    }));
}

/**
 * An installed engine's vendor sign-in here, where a device makes one (`signed_in` true or false):
 * while one waits on the owner, what to do, its page's button, the paste box where its CLI
 * takes a code, and Cancel; else whether it is signed in, how the last one ended, and Sign in
 * or Sign out, while no sign-in is going here.
 */
function signin(row, report) {
  if (typeof row.signed_in !== "boolean" || row.state !== "installed") {
    return null;
  }
  const mine = report !== null && report.engine === row.engine ? report : null;
  if (mine !== null && Object.hasOwn(WAITING, mine.state)) {
    return h("div", { class: "signin" },
      h("p", {}, WAITING[mine.state](mine, row)),
      mine.url === null ? null
        : act("Open the sign-in page", () => window.tinyassets.openSigninPage()),
      mine.accepts_code && mine.state === "open" ? pasteBox(row) : null,
      // A sign-out is the CLI's own, ending within its bound: the window offers no cancel.
      mine.state === "signing_out" ? null
        : act("Cancel the sign-in", () => window.tinyassets.cancelSignIn(), true));
  }
  const going = report !== null && Object.hasOwn(WAITING, report.state);
  return h("div", { class: "signin" },
    mine !== null && Object.hasOwn(ENDED, mine.state)
      ? h("p", { class: "bad" }, ENDED[mine.state](mine)) : null,
    h("p", {}, row.signed_in ? `Signed in to ${row.name} here.`
      : `Not signed in to ${row.name} here.`),
    going ? null : row.signed_in
      ? act(`Sign out of ${row.name}`, () => window.tinyassets.signOutEngine(row.engine), true)
      : act(`Sign in to ${row.name}`, () => window.tinyassets.signInEngine(row.engine)));
}

function engines({ engines: rows, installs, signin: report }) {
  if (rows === null || rows === undefined) {
    return null;
  }
  return h("section", {},
    h("h2", {}, "Engines"),
    h("p", { class: "muted" }, "Each engine is its maker's own command-line agent, installed " +
      "here as TinyAssets pins it, byte for byte, and signed in with its maker's own sign-in. " +
      "Your agents run on the ones installed here."),
    rows.map((row) => {
      const [said, label] = (ENGINE[row.state] ?? ENGINE.missing)(row);
      return h("div", { class: "engine" },
        h("p", {}, h("strong", {}, row.name), ` ${said}`),
        label === null || !installs ? null
          : act(`${label} ${row.name}`, () => window.tinyassets.installEngine(row.engine)),
        signin(row, report ?? null));
    }));
}

function paint(...children) {
  main.replaceChildren(h("h1", {}, "TinyAssets"), ...children.flat());
}

/** How many renders began: only the latest paints, as answers may come back out of order. */
let renders = 0;

async function render() {
  const mine = ++renders;
  const view = await window.tinyassets.view();
  if (mine !== renders) {
    return;
  }
  if (view.kind === "signing-in") {
    paint(h("p", {}, "Finish signing in in your browser."),
          act("Cancel", () => window.tinyassets.cancel(), true));
    return;
  }
  if (view.kind === "signed-out") {
    paint(said(view),
          h("p", {}, "Sign in to use TinyAssets on this computer. Signing in opens your browser."),
          act("Sign in", () => window.tinyassets.signIn()),
          keptNote(view),
          computer(view, false),
          engines(view));
    return;
  }
  paint(said(view),
        computer(view, true),
        engines(view),
        view.account === null ? null : plan(view.account),
        view.runs === null ? null : runs(view.runs),
        h("p", {}, act("Open TinyAssets", () => window.tinyassets.openApp()),
                   act("Sign out", () => window.tinyassets.signOut(), true)),
        keptNote(view));
}

window.tinyassets.onChanged(() => render());
render();
