// The desktop window's page: what the app's main process says the owner's sign-in and state
// are (`window.ts` `View`), shown read-only, and the owner's four acts. It holds no token and
// reaches nothing but the preload's calls; every value is set as text.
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
          keptNote(view));
    return;
  }
  paint(said(view),
        view.account === null ? null : plan(view.account),
        view.runs === null ? null : runs(view.runs),
        h("p", {}, act("Open TinyAssets", () => window.tinyassets.openApp()),
                   act("Sign out", () => window.tinyassets.signOut(), true)),
        keptNote(view));
}

window.tinyassets.onChanged(() => render());
render();
