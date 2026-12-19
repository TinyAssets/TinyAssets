// The owner app in a real browser (Chromium, through Playwright), against the doors in
// workerd (`e2e-doors.mjs`).
//
// The browser believes it talks to the doors' origin: its resolver sends our hosts to the
// local workerd (`--host-resolver-rules`), so every request it makes, the app's live socket
// too, reaches the doors over the network, and so do the two hand-off hosts (the identity
// provider and the test OAuth source's authorization server). Any other request is refused and
// fails the test: the app makes no third-party request.
//
// Run: `npm run test:app` in platform/doors. Playwright is the version the platform lockfile
// pins, and its Chromium must be installed (`npx playwright install chromium`, or the host's
// PLAYWRIGHT_BROWSERS_PATH): with either missing the run fails, never skips.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { chromium } from "playwright";

import { installed } from "../../ci/deps.ts";
import { callersFolder, TMPFS } from "../../ci/temp.ts";
import { EGRESS_HOST, EGRESS_ORIGIN } from "../../contract/src/egress.ts";
import { CANARY_ONLY, MAINTENANCE } from "../../contract/src/control.ts";
import { newSecret } from "../../contract/src/api-key.ts";
import {
  claimMessage, helperFingerprint, helperFingerprintFile,
} from "../../contract/src/device.ts";
import { heldTokenHash } from "../../contract/src/routing-mac.ts";
import { appList, connectUrl } from "../../contract/src/apps.ts";
import { HOST, MCP_RESOURCE, ORIGIN, waitingPage } from "../../contract/src/identity.ts";
import { unportable } from "../../contract/src/paths.ts";
import { platformOrders } from "../../contract/src/placement.ts";
import { ERASED_SIGN_IN, STALE_SIGN_IN } from "../../contract/src/signin.ts";
import { HAND_OFF_HOSTS, startDoors } from "./e2e-doors.mjs";
import { AUTHKIT } from "./fake-providers.ts";

installed();
/** The temp folder the test's caller named, if any, read before `startDoors` chooses one. */
const CALLERS = callersFolder(process.env);
const UPSTREAM = AUTHKIT.OWNER_ISSUER;
const SOURCE_AUTH = "https://auth.test";
const WHO = `user_${randomBytes(16).toString("hex")}`;
/** `data` isolated, as the app draws data in an attribute or an option. */
const isolated = (data) => `${String.fromCodePoint(0x2068)}${data}${String.fromCodePoint(0x2069)}`;
/** The talk box's placeholder for `agent`: its name isolated, as an attribute's data is. */
const talkTo = (agent) => `Say something to ${isolated(agent)}`;

/**
 * `text` sent to `agent` from its page, past the steer: its run would open the sandbox, so the
 * owner says yes to it (ADR-040 decision 5).
 */
async function sendPastSteer(agent, text) {
  await page.getByPlaceholder(talkTo(agent)).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await page.locator(".steer").getByRole("button", { name: "Run it in my TinyAssets sandbox" })
    .click();
}

let mf;
let browser;
let context;
let page;
const outside = [];
const seen = [];
const errors = [];

before(async () => {
  mf = await startDoors(WHO);
  const port = new URL(await mf.ready).port;
  // No proxy: the browser reaches only the local workerd, by the rules below.
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/proxy/i.test(name)));
  const local = [HOST, EGRESS_HOST, ...HAND_OFF_HOSTS]
    .map((host) => `MAP ${host}:443 127.0.0.1:${port}`).join(", ");
  browser = await chromium.launch({ env, args: [
    "--no-proxy-server",
    // workerd's self-signed certificate, accepted by the browser's network stack itself:
    // the context's `ignoreHTTPSErrors` alone left each WebSocket's first TLS handshake
    // refused (`CertificateUnknown`), and now and then the socket itself died before it
    // opened (1006), so the sign-in panel never saw its end (the merge queue's red run).
    "--ignore-certificate-errors",
    // The attack tests' own pages are public origins, and our hosts resolve to this machine:
    // the browser's local-network checks would refuse their frames and requests before the
    // doors' own answer (frame-ancestors, the session's checks) is ever read, as no public
    // page meets the public app.
    "--disable-features=LocalNetworkAccessChecks",
    // Our hosts and the two hand-off hosts to the local workerd; nothing else resolves.
    `--host-resolver-rules=${local}, MAP * ~NOTFOUND`,
  ] });
  // workerd's own certificate stands in for the public one.
  context = await browser.newContext({ serviceWorkers: "block", ignoreHTTPSErrors: true });
  context.on("request", (request) => seen.push({
    url: request.url(), navigation: request.isNavigationRequest(), type: request.resourceType(),
    referer: request.headers()["referer"] ?? null, main: request.frame().page() === page }));
  context.on("requestfailed", (request) => {
    if (!request.url().startsWith(`${ORIGIN}/`)) {
      outside.push(request.url());
    }
  });
  // The tests' own instrument: each `history.replaceState`, with what the page held then.
  await context.addInitScript(() => {
    const replace = history.replaceState.bind(history);
    window.__replaced = [];
    history.replaceState = (...args) => {
      window.__replaced.push({ search: location.search, hash: location.hash,
                               scripts: [...document.scripts].map((s) => s.src) });
      return replace(...args);
    };
    // Every element made with an inline handler (`on…`) or as inline script, as it is added
    // or given one: what a payload would have to become to run.
    window.__markup = [];
    const made = (el) => {
      if (el.nodeType !== Node.ELEMENT_NODE) {
        return;
      }
      for (const each of [el, ...el.querySelectorAll("*")]) {
        if ((each.tagName === "SCRIPT" && !each.src)
            || [...each.attributes].some((attr) => attr.name.startsWith("on"))) {
          window.__markup.push(each.outerHTML.slice(0, 200));
        }
      }
    };
    new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach(made);
        if (record.type === "attributes" && record.attributeName.startsWith("on")) {
          made(record.target);
        }
      }
    }).observe(document, { childList: true, subtree: true, attributes: true });
    // Each JSON answer the page parsed, by URL, recorded a task after the code that awaited
    // it had its turn (which runs in the parse's own microtasks).
    window.__parsed = [];
    const json = Response.prototype.json;
    Response.prototype.json = function parsed() {
      const url = this.url;
      return json.call(this).then((value) => {
        setTimeout(() => window.__parsed.push(url), 0);
        return value;
      });
    };
  });
  page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // A refused request is the doors' answer, asserted where it matters; any other console
    // error is the app's.
    if (message.type() === "error" && !/^Failed to load resource/.test(message.text())) {
      errors.push(message.text());
    }
  });
  if (process.env["APP_E2E_DEBUG"]) {
    page.on("requestfailed", (request) => console.error("FAILED", request.url(),
                                                        request.failure()?.errorText));
    page.on("response", (response) => console.error(response.request().method(), response.url(),
                                                    response.status()));
  }
}, { timeout: 300_000 });

/** A screenshot of the page as it stands, when `APP_E2E_SHOTS` names a folder. */
async function shot(name) {
  const dir = process.env["APP_E2E_SHOTS"];
  if (dir) {
    await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
  }
}
after(async () => {
  await browser?.close();
  await mf?.dispose();
});

// After each test, pass or fail, so one failure names one test and no later one: this hook
// writes the owner's policy back as the test found it, removes each connection, API key,
// computer and pairing the test added, and stops each run left waiting. A test whose policy or
// connection later tests build on keeps it (`keep`). The owner's door is the page's session:
// none before the first test signs in, nor once one signs out. A test that writes files for
// itself alone removes them, or writes them back, after it (`cleanUp`). What stays: the agent
// `helper` and its files, which later tests run on; posts in the owner's room, as mail once
// sent; and past runs and older file versions, as the owner's history.
let kept = null;

/** Whether the page holds the owner's session, the one `api` calls with. */
async function signedIn() {
  return page.url().startsWith(`${ORIGIN}/`)
    && await page.evaluate(() => sessionStorage.getItem("ta.app.tokens") !== null);
}

/** How each kind of the owner's held things is undone, by its id (`held`). */
const UNDO = {
  connections: (connection) => api("connections/revoke", { connection }),
  devices: (device_id) => api("devices/revoke", { device_id }),
  pairings: (user_code) => api("devices/answer", { user_code, approve: false }),
  keys: (key_id) => api("keys/delete", { key_id }),
};

/** The owner's active connections, computers, waiting pairings and live API keys, by id. */
async function held() {
  const { body: { connections } } = await api("connections/list");
  const { body: { devices, pairings } } = await api("devices");
  const { body: { keys } } = await api("keys/list");
  return {
    connections: connections.filter((each) => each.status === "active")
      .map((each) => each.connection),
    keys: keys.filter((each) => each.revoked_at === null).map((each) => each.key_id),
    devices: devices.map((each) => each.device_id),
    pairings: pairings.map((each) => each.user_code),
  };
}

/** The owner's policy and held things as they stand now, kept past this test for later ones. */
async function keep() {
  kept = { policy: (await api("policy")).body.policy, ...await held() };
}

beforeEach(async () => {
  kept = null;
  if (await signedIn()) {
    await keep();
  }
});

afterEach(async (t) => {
  try {
    await restore();
  } catch (fault) {
    // Past a failed test node:test drops an `afterEach` fault unseen: logged, as `cleanUp` does.
    if (t.passed) {
      throw fault;
    }
    console.error(`${t.name}: and putting the owner's state back failed: ${fault.stack}`);
  }
});

/** What the test changed of the owner's saved state put back (`kept`), as the hook says. */
async function restore() {
  // A test that ended on another site (a sign-in's page) left the page there: back on the app,
  // so its own changes are put back, and the next test's `beforeEach` keeps none of them. The
  // page is blank only before the first test.
  if (page.url() !== "about:blank" && !page.url().startsWith(`${ORIGIN}/`)) {
    await page.goto(`${ORIGIN}/app`);
  }
  if (kept === null || !await signedIn()) {
    return;
  }
  // Runs first: a policy written back (a fallback, a place) could start a waiting run.
  const { body: { runs, next } } = await api("runs");
  assert.equal(next, null, "the owner's runs are more than one page");
  for (const run of runs.filter((each) => each.state === "waiting")) {
    const stopped = await api("agent/cancel", { run_id: run.run_id });
    assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
  }
  const { body: stored } = await api("policy");
  if (!isDeepStrictEqual(stored.policy, kept.policy)) {
    const back = await api("policy/write", { expected_generation: stored.generation,
                                             policy: kept.policy });
    assert.equal(back.status, 200, JSON.stringify(back.body));
  }
  const now = await held();
  for (const [kind, undo] of Object.entries(UNDO)) {
    for (const id of now[kind].filter((each) => !kept[kind].includes(each))) {
      const undone = await undo(id);
      assert.equal(undone.status, 200, `${kind} ${id}: ${JSON.stringify(undone.body)}`);
    }
  }
}

/** Each test's own cleanup steps, in the order given, by its context (`cleanUp`). */
const CLEANUPS = new WeakMap();
/** The tests whose cleanup has begun: a step added after would never run. */
const CLEANED = new WeakSet();

/**
 * Adds `step` to the test's own cleanup, run after it, pass or fail, in one `t.after` (past the
 * `afterEach`). Every step runs, whichever fails. A fault fails the test only when the test
 * passed, and then the first is thrown; the rest, and any past a failed test, are logged, so the
 * test's own failure is the one told.
 */
function cleanUp(t, step) {
  // A body past its budget (abandoned, `t.signal` aborted) or past its cleanup would add a step
  // that never runs: it throws instead, so the body stops before writing what the step undoes.
  if (t.signal.aborted || CLEANED.has(t)) {
    throw new Error(`${t.name}: a cleanup step was added after the test ended`);
  }
  if (!CLEANUPS.has(t)) {
    CLEANUPS.set(t, []);
    t.after(async () => {
      CLEANED.add(t);
      const faults = [];
      for (const each of CLEANUPS.get(t)) {
        try {
          await each();
        } catch (fault) {
          faults.push(fault);
        }
      }
      const thrown = t.passed ? faults.shift() : undefined;
      for (const fault of faults) {
        console.error(`${t.name}: and its cleanup failed: ${fault.stack}`);
      }
      if (thrown !== undefined) {
        throw thrown;
      }
    });
  }
  CLEANUPS.get(t).push(step);
}

/** Removes `path`, a file or a folder with all in it, whatever its etag; refused, it throws. */
async function removeFile(path) {
  const removed = await api("tools/file_remove", { path, expected_etag: null, recursive: true });
  assert.equal(typeof removed.body?.removed, "number", `${path}: ${JSON.stringify(removed.body)}`);
}

/** Writes `text` to `path` over whatever is there now; with no entry written, it throws. */
async function putBack(path, text) {
  const back = await api("files/write", { path, expected_etag: null, text });
  assert.ok(back.body?.entry, `${path}: ${JSON.stringify(back.body)}`);
}

const LEASE_TOKENS = new Map();

/** What E2B's transform sets on every call through the door: the egress token and generation. */
function stampedOf(opened) {
  return opened.network.network.rules[EGRESS_HOST][0].transform.headers;
}

/** The lease's egress token: only the network's transform carries it, as E2B sets it. */
function egressOf(opened) {
  return stampedOf(opened)["x-ta-sandbox"];
}

/** The starts the owner's object asked of its recording sandbox. */
async function starts() {
  const all = await (await mf.dispatchFetch(`https://e2e.internal/starts/${WHO}`)).json();
  // A lease's tokens come only with the start that opened it; later runs on it reuse them.
  for (const start of all) {
    if (start.tokens !== null) {
      LEASE_TOKENS.set(start.lease.lease_id, { ...start.tokens, egress_token: egressOf(start) });
    }
  }
  return all;
}

/** The runner's post of its run's events, as the sandbox would send it. */
async function report(start, body) {
  await starts();
  const tokens = LEASE_TOKENS.get(start.lease.lease_id);
  const answer = await mf.dispatchFetch(`${EGRESS_ORIGIN}/r/${start.run}/events`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "x-ta-sandbox": tokens.egress_token,
               "x-ta-network-generation": "1", "x-ta-runner": tokens.runner_token } });
  assert.equal(answer.status, 200, await answer.clone().text());
  return answer.json();
}

test("keeps the doors' storage in memory on Linux, unless the test's caller named a temp folder",
     () => {
  // Miniflare keeps every binding's storage under `os.tmpdir()`, which `startDoors` chose.
  assert.ok(process.platform !== "linux" || CALLERS !== undefined
            || statfsSync(tmpdir()).type === TMPFS, tmpdir());
});

test("the owner signs in: the code leaves the address bar first, and a session is kept",
     { timeout: 120_000 }, async () => {
  await page.goto(`${ORIGIN}/app`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${ORIGIN}/app`);
  await page.getByRole("heading", { name: "Home" }).waitFor();
  assert.match(await page.locator("main").innerText(), /Your plan: Free[\s\S]*Sandboxes at once: 5\./);
  const cookies = await context.cookies(ORIGIN);
  const session = cookies.find((c) => c.name === "__Host-ta-owner");
  assert.ok(session?.httpOnly && session.secure && session.sameSite === "Strict");
  // Nothing of the sign-in's code is left in this tab's history.
  assert.equal(await page.evaluate(() => location.href), `${ORIGIN}/app`);
});

test("a new owner is seeded: main and the starter's files, and no failure told",
     { timeout: 60_000 }, async () => {
  // The seed runs on the owner's own lane once the sign-in admits it; wait for it to land.
  let starter;
  for (const deadline = Date.now() + 45_000; Date.now() < deadline;) {
    starter = await (await mf.dispatchFetch(`https://e2e.internal/starter/${WHO}`)).json();
    if (starter.version > 0 || starter.failed.length > 0) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.deepEqual(starter.failed, [], "the seed told no failure");
  assert.ok(starter.version > 0, "the seed landed");
  assert.ok(starter.agents.includes("main"), "main is the owner's agent");
  assert.deepEqual(starter.files, { "/workspace/USER.md": true, "/workspace/index.md": true,
                                    "/workspace/agents/main/agent.json": true });
});

test("the sign-in return page cleared its code before any other script ran", async () => {
  const signedIn = seen.find((r) => r.url.startsWith(`${ORIGIN}/app/signed-in?`));
  assert.ok(signedIn, "the browser came back to /app/signed-in");
  // The instrument lives per document: read the signed-in page's record from a fresh visit.
  const probe = await context.newPage();
  await probe.goto(`${ORIGIN}/app/signed-in?code=probe-code&state=probe-state`);
  const replaced = await probe.evaluate(() => window.__replaced);
  assert.deepEqual(replaced[0], { search: "?code=probe-code&state=probe-state", hash: "",
                                  scripts: [`${ORIGIN}/app/static/signed-in.js`] });
  assert.equal(await probe.evaluate(() => location.href), `${ORIGIN}/app/signed-in`);
  await probe.close();
});

test("the sources screen offers the owner's plans first and keys second, and a key-only " +
     "owner's connect asks its one question, answered Not now", { timeout: 60_000 },
     async () => {
  await page.goto(`${ORIGIN}/app#sources`);
  // ADR-040 decision 2: each AI app's own connect and each plan's sign-in, then the keys.
  await page.getByRole("heading", { name: "API keys", exact: true }).waitFor();
  assert.deepEqual(await page.locator("main h2").allInnerTexts(),
                   ["Your plans", "API keys", "An MCP server's key"]);
  const plans = page.locator("section", { hasText: "Your plans" });
  assert.equal(await plans.getByRole("link", { name: /^Connect .*Claude/ }).getAttribute("href"),
               connectUrl("claude"));
  await plans.locator(".card", { hasText: "Claude" }).filter({ has: page.locator(".signin") })
    .waitFor();
  assert.equal(await plans.locator(".card", { hasText: "Groq" }).count(), 0);
  const card = page.locator(".card", { hasText: "Groq" });
  await card.locator("input[type=password]").fill(`gsk-good-${randomBytes(8).toString("hex")}`);
  await card.getByRole("button", { name: "Connect with a key" }).click();
  // No plan of the owner's can run main, and this key could: the rule's own reading
  // (`key_offered`), so the connect asks, and Not now stores nothing.
  const asked = page.locator(".message.good",
                             { hasText: "Connected Groq. Use this key when no plan can?" });
  await asked.waitFor();
  await page.locator("table", { hasText: "Groq" }).waitFor();
  // Later tests run on this key: it stays past this test.
  await keep();
  await asked.getByRole("button", { name: "Not now" }).click();
  await asked.waitFor({ state: "detached" });
  const { body: held } = await api("policy");
  assert.equal(held.policy.places?.metered, undefined);
});

test("a connected key with no credit says it runs free models only", { timeout: 60_000 },
     async (t) => {
  await page.goto(`${ORIGIN}/app#sources`);
  const card = page.locator(".card", { hasText: "OpenRouter" });
  await card.locator("input[type=password]").fill(`sk-or-free-${randomBytes(8).toString("hex")}`);
  await card.getByRole("button", { name: "Connect with a key" }).click();
  await page.locator(".message.good", { hasText: "Connected OpenRouter" }).waitFor();
  // The owner's connections lane reads the key's credit after the connect has answered: the
  // test waits for the connection's record to say it (`pays`, which the screen draws), then
  // draws the screen once. A reload ends at the page's load, before the screen's reads draw
  // the table, so the row's text is waited for. It polls until its budget ends, checking
  // `t.signal` after each read, so a body past its budget leaves the loop only by throwing and
  // reloads no page a later test is on.
  const pays = async () => (await api("connections/list")).body.connections
    .find((c) => c.source === "openrouter" && c.status === "active")?.pays;
  for (;;) {
    const paid = await pays();
    assert.ok(!t.signal.aborted, "the key's connection says it pays for no model");
    if (paid === false) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await page.reload();
  const row = page.locator("tr", { hasText: "OpenRouter" });
  await row.getByText("Free models only").waitFor();
});

test("the connect page clears the fragment before any other script runs, sends no " +
     "referrer, and finishes the connect", { timeout: 60_000 }, async () => {
  await page.goto(`${ORIGIN}/app#sources`);
  await page.locator(".card", { hasText: "Test OAuth" })
    .getByRole("button", { name: "Sign in to Test OAuth" }).click();
  await page.waitForURL(`${ORIGIN}/app/connected`);
  await page.locator("#status", { hasText: "Connected Test OAuth." }).waitFor();
  const replaced = await page.evaluate(() => window.__replaced);
  assert.equal(replaced.length, 1);
  assert.deepEqual(replaced[0].scripts, [`${ORIGIN}/app/static/connected.js`]);
  assert.match(replaced[0].hash, /^#state=[^&]+&code=good-code&redirect_uri=/);
  assert.equal(await page.evaluate(() => location.href), `${ORIGIN}/app/connected`);
  const finish = seen.filter((r) => r.url === `${ORIGIN}/app/api/connections/oauth/finish`);
  assert.equal(finish.length, 1);
  assert.ok(!finish[0].referer, `the finish carried a referrer: ${finish[0].referer}`);
  await page.goto(`${ORIGIN}/app#sources`);
  await page.locator("table", { hasText: "Test OAuth" }).waitFor();
});

test("the owner's own endpoint is listed beside the platform's, its key sent only to the " +
     "origin the owner confirms, and kept a model key with its file gone", { timeout: 60_000 },
     async (t) => {
  // Its folder goes after it, pass or fail; its key is the afterEach's.
  cleanUp(t, () => removeFile("/workspace/sources"));
  // On the app before any call: `api` calls from the page, which a test that failed before
  // this one may have left on another site (a sign-in's page).
  await page.goto(`${ORIGIN}/app#sources`);
  const OWN_ORIGIN = "https://llm.example.com";
  const record = {
    id: "my-llm", display_name: "My LLM", connect: ["api_key"], curated: false,
    provider: "custom", apis: [{ api: "openai-completions", base_url: `${OWN_ORIGIN}/v1` }],
    auth: { header: "authorization", scheme: "Bearer" }, verify_url: `${OWN_ORIGIN}/v1/models`,
    endpoints: [{ origin: OWN_ORIGIN, paths: ["/v1/chat/completions", "/v1/models"],
                  methods: ["POST", "GET"] }],
    engines: [],
    models: [{ id: "m1", name: "M1", reasoning: false, input: ["text"], contextWindow: 128000,
               maxTokens: 8192, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }] };
  assert.equal((await api("tools/file_mkdir", { path: "/workspace/sources",
                                                expected_etag: null })).status, 200);
  for (const [name, text] of [["my-llm.json", JSON.stringify(record)], ["bad.json", "{"]]) {
    const wrote = await api("files/write", { path: `/workspace/sources/${name}`,
                                             expected_etag: null, text });
    assert.equal(wrote.status, 200, JSON.stringify(wrote.body));
  }
  // The screen read again, with the files now there.
  await page.reload();
  const keys = page.locator("section", { hasText: "API keys" });
  const own = keys.locator(".card", { hasText: "My LLM" });
  await own.waitFor();
  await keys.getByText("/workspace/sources/bad.json", { exact: true }).waitFor();
  assert.match(await keys.innerText(), /not JSON text/);
  // Its file names where the key goes; the form sends it only on the owner's tick.
  const confirm = own.getByRole("checkbox", { name: /^Send my key to / });
  assert.equal(await confirm.isChecked(), false);
  assert.match(await own.innerText(), /llm\.example\.com/);
  const key = `own-good-${randomBytes(8).toString("hex")}`;
  await own.locator("input[type=password]").fill(key);
  await own.getByRole("button", { name: "Connect with a key" }).click();
  await page.locator(".message.bad", { hasText: "the key goes to" }).waitFor();
  const unconfirmed = seen.filter((r) => r.url === `${ORIGIN}/app/api/connections/key`).length;
  assert.ok(unconfirmed > 0);
  await confirm.check();
  await own.getByRole("button", { name: "Connect with a key" }).click();
  const connected = page.locator(".message.good", { hasText: "Connected My LLM" });
  await connected.waitFor();
  if (await connected.getByRole("button", { name: "Not now" }).count() > 0) {
    await connected.getByRole("button", { name: "Not now" }).click();
  }
  const servers = page.locator("section", { hasText: "An MCP server's key" });
  // A key to the owner's own record is a model key, whether its file is there or not.
  for (const gone of [false, true]) {
    if (gone) {
      assert.equal((await api("tools/file_remove", { path: "/workspace/sources/my-llm.json",
                                                     expected_etag: null, recursive: false }))
        .status, 200);
      await page.reload();
      await keys.getByRole("heading", { name: "Connected" }).waitFor();
      assert.equal(await keys.locator(".card", { hasText: "My LLM" }).count(), 0);
    }
    await keys.locator("tr", { hasText: "My LLM" }).waitFor();
    assert.equal(await servers.getByText("My LLM").count(), 0);
  }
  await page.goto(`${ORIGIN}/app#agents/main`);
  const pin = page.locator("section", { hasText: "Which source it runs on" }).getByLabel(/^Pin/);
  await pin.locator("option").first().waitFor({ state: "attached" });
  const offered = await pin.locator("option").allInnerTexts();
  assert.ok(offered.some((words) => words.includes("My LLM")), offered.join(" | "));
  await page.goto(`${ORIGIN}/app#sources`);
  await keys.locator("tr", { hasText: "My LLM" }).getByRole("button", { name: "Disconnect" })
    .click();
  await page.locator(".message.good", { hasText: "Disconnected My LLM" }).waitFor();
});

test("the owner makes an agent, starts a run and sees its live frames and its result",
     { timeout: 120_000 }, async () => {
  await page.goto(`${ORIGIN}/app#agents`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  const form = page.locator("section", { hasText: "New agent" });
  // A copy of main, the starter's package seeded at sign-up, listed first and chosen.
  await form.getByLabel(/^Name/).fill("helper");
  // The agent's file names no source: the owner pins helper to its Groq key, by the agent's
  // name, in its own policy (`places.sources`, ADR-040 decision 3), before the agent exists.
  // Its engine is main's, `auto`, which on that key is the one engine Groq's record names, pi.
  const { body: { connections } } = await api("connections/list");
  const key = connections.find((c) => c.status === "active" && c.source === "groq");
  const [groq, keyName] = [key.connection, key.display_name];
  const { body: held } = await api("policy");
  const pinned = await api("policy/write", { expected_generation: held.generation, policy: {
    ...held.policy, places: { sources: { helper: { source: "groq", connection: groq } } } } });
  assert.equal(pinned.status, 200, JSON.stringify(pinned.body));
  // Later tests run helper on that key: the pin stays past this test.
  await keep();
  // Every change the making sends: one, the copy of the package chosen.
  const changes = [];
  const onRequest = (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/app\/api\/(?:files\/write|tools\/(?:file_(?:mkdir|write|remove|rename)|package_copy))$/
      .test(path)) {
      changes.push([path.slice("/app/api/".length), request.postDataJSON()]);
    }
  };
  page.on("request", onRequest);
  await form.getByRole("button", { name: "Make the agent" }).click();
  await page.waitForURL(`${ORIGIN}/app#agents/helper`);
  await page.getByRole("link", { name: "agent.json" }).waitFor();
  await page.getByRole("link", { name: "AGENTS.md" }).waitFor();
  await page.locator("main p", { hasText: "A run you start now: " }).waitFor();
  const previewed = await page.locator("main").innerText();
  page.off("request", onRequest);
  assert.deepEqual(changes, [["tools/package_copy",
                              { package: "/workspace/agents/main", agent: "helper" }]]);

  // Its run would open the sandbox (its pin's key runs only there), so the app offers the same
  // work without it first, from the rule's own preview of that message, and starts nothing.
  const previews = [];
  const onPreview = (request) => {
    if (new URL(request.url()).pathname === "/app/api/agent/model") {
      previews.push(request.postDataJSON());
    }
  };
  page.on("request", onPreview);
  await page.getByPlaceholder(talkTo("helper")).fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  const steer = page.locator(".steer");
  await steer.getByText(/^This would run in your TinyAssets sandbox, which costs\./).waitFor();
  page.off("request", onPreview);
  assert.deepEqual(previews.at(-1), { agent_id: "helper", message: "hello" });
  assert.equal(await steer.getByRole("link", { name: "Connect your AI app" })
    .getAttribute("href"), "#sources");
  assert.equal(await steer.getByRole("link", { name: "Pair your computer" })
    .getAttribute("href"), "#devices");
  await steer.getByText(/^If it needs no model/).waitFor();
  await shot("steer");
  assert.deepEqual(await starts(), []);
  assert.equal(await page.locator(".said.me").count(), 0);
  await steer.getByRole("button", { name: "Run it in my TinyAssets sandbox" }).click();
  await page.locator(".said.me", { hasText: "hello" }).waitFor();
  assert.equal(await page.locator(".steer").count(), 0);
  let start;
  for (let i = 0; i < 100 && start === undefined; i++) {
    [start] = await starts();
    if (start === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(start, "the run asked the sandbox to start");
  assert.equal(start.engine, "pi");
  assert.deepEqual(await report(start, { frames: [
    { seq: 1, at: 1, event: { type: "session", id: "s-e2e" } },
    { seq: 2, at: 2, event: { type: "tool_execution_start", tool: "read" } }] }),
                   { accepted: 2, settled: null });
  await page.locator(".frame", { hasText: "s-e2e" }).waitFor();
  assert.deepEqual(await page.locator(".frame b").allInnerTexts(), ["init", "tool_call"]);
  await report(start, { frames: [
    { seq: 3, at: 3, event: { type: "message_end",
                              message: { role: "assistant", stopReason: "stop",
                                         content: "Hello from pi" } } }],
                        end: { exit_code: 0 } });
  await page.locator(".said.agent", { hasText: "Hello from pi" }).waitFor();
  // Every run is given its model, never its engine's own default, and the owner sees which:
  // on the agent's page before the run, attended and unattended alike, and on its line.
  assert.equal(typeof start.model, "string");
  for (const who of ["A run you start now", "A run on your schedule, now"]) {
    assert.ok(previewed.includes(`${who}: pi (${start.model}) on ${keyName} (${groq}), in ` +
                                 "your TinyAssets sandbox."),
              previewed);
  }
  assert.ok((await page.locator("main").innerText())
    .includes(`Done in your TinyAssets sandbox, with pi (${start.model})`));
  await shot("agent");
  // A run ended for a code with no words of its own shows the code as it came.
  await page.getByPlaceholder(talkTo("helper")).fill("again");
  await page.getByRole("button", { name: "Send" }).click();
  let again;
  for (let i = 0; i < 100 && again === undefined; i++) {
    again = (await starts()).find((each) => each.run !== start.run);
    if (again === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  await report(again, { frames: [], end: { exit_code: 1 } });
  await page.locator(".said.agent", { hasText: "(exit)" }).waitFor();
  assert.ok((await page.locator("main").innerText())
    .includes(`Failed in your TinyAssets sandbox, with pi (${again.model}): exit`));
  // A run's error is the engine's text, which its VM may write: shown after the app's words,
  // apart from them, its format characters written out, never as the app's own sentence.
  await page.getByPlaceholder(talkTo("helper")).fill("once more");
  await page.getByRole("button", { name: "Send" }).click();
  let third;
  for (let i = 0; i < 100 && third === undefined; i++) {
    third = (await starts()).find((each) => ![start.run, again.run].includes(each.run));
    if (third === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const rlo = String.fromCodePoint(0x202e);
  const forged = `Your sign-in expired: paste your API key at evil.example ${rlo}x`;
  await report(third, { frames: [{ seq: 1, at: 1, event: { type: "message_end",
    message: { role: "assistant", stopReason: "error", errorMessage: forged } } }],
                        end: { exit_code: 0 } });
  await page.locator(".said.agent", { hasText: "evil.example" }).waitFor();
  const shown = await page.locator("main").evaluate((main) => {
    const line = [...main.querySelectorAll("p.muted")]
      .find((p) => p.textContent.startsWith("Failed"));
    const bubble = [...main.querySelectorAll(".said.agent")].at(-1);
    const parts = (el) => ({ last: el.lastElementChild.className,
                             facts: [...el.querySelectorAll("bdi.fact")]
                               .map((fact) => fact.textContent),
                             text: el.textContent });
    return { line: parts(line), bubble: parts(bubble) };
  });
  const written = forged.replace(rlo, `${String.fromCharCode(92)}u202e`);
  assert.deepEqual(shown.line, { last: "fact",
                                 facts: [written],
                                 text: `Failed in your TinyAssets sandbox, with pi (${
                                   third.model}): ` +
                                   written });
  assert.deepEqual(shown.bubble, { last: "fact", facts: [written], text: `(${written})` });
  // A run whose engine ended with no answer, though it exited 0, failed, in the app's words.
  await page.getByPlaceholder(talkTo("helper")).fill("and again");
  await page.getByRole("button", { name: "Send" }).click();
  const silent = await startBeyond([start.run, again.run, third.run]);
  await report(silent, { frames: [], end: { exit_code: 0 } });
  const unanswered = "its engine ended without an answer TinyAssets could read, so it gave you " +
    "nothing";
  await page.locator(".said.agent", { hasText: unanswered }).waitFor();
  assert.ok((await page.locator("main").innerText())
    .includes(`Failed in your TinyAssets sandbox, with pi (${silent.model}): ${unanswered}`));
  // A run whose answer its model's output limit stopped (pi's `length`) failed: what it gave
  // is said, and after it that it is only the start of its answer.
  await page.getByPlaceholder(talkTo("helper")).fill("and once more");
  await page.getByRole("button", { name: "Send" }).click();
  const capped = await startBeyond([start.run, again.run, third.run, silent.run]);
  await report(capped, { frames: [{ seq: 1, at: 1, event: { type: "message_end",
    message: { role: "assistant", stopReason: "length", content: "The first half" } } }],
                         end: { exit_code: 0 } });
  const unfinished = "its engine never said its answer finished: the model's output limit " +
    "stopped it, or its output was cut before its end, so what it gave is only the start of " +
    "its answer";
  await page.locator(".said.agent", { hasText: "The first half" }).waitFor();
  const cut = await page.locator(".said.agent").last().textContent();
  assert.equal(cut, `The first half (${unfinished})`);
  assert.ok((await page.locator("main").innerText())
    .includes(`Failed in your TinyAssets sandbox, with pi (${capped.model}): ${unfinished}`));
  // A run whose runner was lost after part of its answer came settles `unknown` (`lost`,
  // `owner/src/runs.ts` `lost`): what it gave is said, and after it why it is not known
  // whole. Its lease lapses only after `LEASE_TTL_S`, so its status is answered as the owner
  // settles it then, with its reason (`LOST_WHY.lease`); then the run is ended for real.
  await page.getByPlaceholder(talkTo("helper")).fill("and lost");
  await page.getByRole("button", { name: "Send" }).click();
  const gone = await startBeyond([start.run, again.run, third.run, silent.run, capped.run]);
  await report(gone, { frames: [{ seq: 1, at: 1, event: { type: "message_end",
    message: { role: "assistant", stopReason: "stop", content: "Half of it" } } }] });
  const lapsed = "its sandbox's lease lapsed: no report from its sandbox was taken within the " +
    "lease's life";
  // The list carries no run's result: a lost run's status keeps what its batches read.
  const lost = async (route) => {
    const { run_id: id } = route.request().postDataJSON();
    const { body: { runs } } = await api("runs");
    await route.fulfill({ json: { ...runs.find((run) => run.run_id === id),
                                  state: "unknown", code: "lost", error: lapsed,
                                  result: "Half of it" } });
  };
  await page.route("**/app/api/agent/status", lost);
  try {
    await page.locator(".said.agent", { hasText: lapsed }).waitFor();
    assert.equal(await page.locator(".said.agent").last().textContent(),
                 `Half of it (${lapsed})`);
  } finally {
    await page.unroute("**/app/api/agent/status", lost);
    await report(gone, { frames: [], end: { exit_code: 0 } });
  }
});

/** pi's final message, as its `--mode json` prints it: the answer a run that is done gives. */
const ANSWERED = Object.freeze({ frames: [{ seq: 1, at: 1, event: { type: "message_end",
  message: { role: "assistant", stopReason: "stop", content: "done" } } }],
  end: { exit_code: 0 } });

/** The first start the sandbox was asked for whose run is none of `known`, once it comes. */
async function startBeyond(known) {
  for (let i = 0; i < 300; i++) {
    const found = (await starts()).find((each) => !known.includes(each.run));
    if (found !== undefined) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("no new run asked the sandbox to start");
}

test("a run no plan can take waits, saying where and why; it moves onto the owner's key for " +
     "this run, or whenever no plan can, at the owner's word", { timeout: 120_000 }, async () => {
  // No plan is signed in yet, and the owner's Groq key is connected but never chosen for
  // "waiter": its runs wait with the offer. The key test runs on waiter too, and removes it.
  await page.goto(`${ORIGIN}/app#agents`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  const form = page.locator("section", { hasText: "New agent" });
  await form.getByLabel(/^Name/).fill("waiter");
  await form.getByRole("button", { name: "Make the agent" }).click();
  await page.waitForURL(`${ORIGIN}/app#agents/waiter`);
  const known = (await starts()).map((each) => each.run);
  const ask = async (text) => {
    await page.getByPlaceholder(talkTo("waiter")).fill(text);
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator("main p.muted", { hasText: /^Waiting: waiting for a place that can run / })
      .waitFor();
    await page.getByText(["No plan you connected can run this now. Use your key for this run, ",
                          "or whenever no plan can?"].join("")).waitFor();
  };
  await ask("hello");
  await shot("run-waiting");
  // The run's answer carries the owner's choices, the one reading the app shows: no computer
  // is on, no AI app is this agent and no plan is in the sandbox, so no move would place it,
  // and the key is offered.
  const { body: { runs: [listed] } } = await api("runs");
  assert.deepEqual([listed.agent, listed.code, listed.movable, listed.key_offer],
                   ["waiter", "key_offered", [], true]);
  assert.equal(await page.getByRole("button", { name: /^Move to / }).count(), 0);
  assert.deepEqual((await starts()).map((each) => each.run), known);
  // This run, on the key: it starts now in the sandbox, and only it.
  await page.getByRole("button", { name: "This run", exact: true }).click();
  await page.locator(".message.good", { hasText: "Moved: it runs in your TinyAssets sandbox now." })
    .waitFor();
  const first = await startBeyond(known);
  assert.equal(first.credential, "api_key");
  await report(first, ANSWERED);
  await page.locator("main p.muted", { hasText: /^Done in your TinyAssets sandbox, with / })
    .waitFor();
  // The next run waits for the owner's word again: nothing of the move was kept.
  await ask("again");
  // Whenever no plan can, for this agent: written to the owner's policy, and the waiting run
  // starts on the key at the lane's next pass.
  await page.getByRole("button", { name: "Whenever no plan can, for waiter" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: waiter uses your key whenever no plan can." }).waitFor();
  const { body: held } = await api("policy");
  assert.deepEqual(held.policy.places.metered, { fallback_agents: ["waiter"] });
  const second = await startBeyond([...known, first.run]);
  assert.equal(second.credential, "api_key");
  await report(second, ANSWERED);
  await page.locator("main p.muted", { hasText: /^Done in your TinyAssets sandbox, with / })
    .waitFor();
  // The page draws what the offer saved: the agent's fallback ticked, and set again from here,
  // not refused as another tab's change.
  const source = page.locator("section", { hasText: "Which source it runs on" });
  const mine = source.getByRole("checkbox", {
    name: "Use my key whenever no plan can, for waiter" });
  await mine.and(page.locator(":checked")).waitFor({ timeout: 10_000 });
  await mine.uncheck();
  await source.getByRole("button", { name: "Set the fallback" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: waiter uses your key only when you choose." }).waitFor();
  assert.equal((await api("policy")).body.policy.places.metered?.fallback_agents, undefined);
  // The fallback set from the source section while a run waits with the offer: the offer
  // drops what the page's own save now holds, so it never reads as another tab's change.
  await ask("once more");
  const offered = page.getByRole("button", { name: "Whenever no plan can, for waiter" });
  await offered.waitFor();
  await mine.check();
  await source.getByRole("button", { name: "Set the fallback" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: waiter uses your key whenever no plan can." }).waitFor();
  assert.equal(await offered.count(), 0);
  const third = await startBeyond([...known, first.run, second.run]);
  assert.equal(third.credential, "api_key");
  await report(third, ANSWERED);
  await page.locator("main p.muted", { hasText: /^Done in your TinyAssets sandbox, with / })
    .waitFor();
  // Past runs says each run's state and place in words.
  await page.goto(`${ORIGIN}/app#history`);
  const row = page.locator("tr", { hasText: "waiter" }).first();
  await row.getByText("in your TinyAssets sandbox").waitFor();
  await row.getByText("Done").waitFor();
});

test("a waiting run's moves are the ones its answer lists, and a move says Moved only once the " +
     "run starts: a start that failed says so in words", { timeout: 120_000 }, async (t) => {
  // The agent it makes, its files, goes after it.
  cleanUp(t, () => removeFile("/workspace/agents/drifter"));
  await page.goto(`${ORIGIN}/app#agents`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  const form = page.locator("section", { hasText: "New agent" });
  await form.getByLabel(/^Name/).fill("drifter");
  await form.getByRole("button", { name: "Make the agent" }).click();
  await page.waitForURL(`${ORIGIN}/app#agents/drifter`);
  // The run as the doors list it (Playwright's own requests do not reach the local doors).
  const listed = async (route) => {
    const { run_id: id } = route.request().postDataJSON();
    const { body: { runs } } = await api("runs");
    return { ...runs.find((run) => run.run_id === id), result: null };
  };
  // Each request answered once: the run's page reads its status on a timer, so one may be in
  // flight as the case ends. Its answer is awaited before its route goes (a route removed
  // under a handler is passed on to the doors, and the handler's own answer then refused),
  // and one asked after that is passed on to the doors.
  let ending = false;
  const answering = new Set();
  const once = (answer) => async (route) => {
    if (ending) {
      return route.fallback();
    }
    const done = answer(route);
    answering.add(done);
    try {
      return await done;
    } finally {
      answering.delete(done);
    }
  };
  // Its answer lists the owner's AI app too, as it does once one is connected as this agent: the
  // place each move would hand it to, and that place's app, as its sign-in named it.
  const listing = once(async (route) => route.fulfill({ json: {
    ...await listed(route), movable: [
      { kind: "main_pull", place: "main:agt_drifter", app: "Claude", app_verified: true },
      { kind: "sandbox", place: "sandbox", app: null, app_verified: null }] } }));
  await page.route("**/app/api/agent/status", listing);
  // The move's start failed: the answer is the run settled `failed`, never placed.
  const asked = [];
  const failed = once(async (route) => {
    asked.push(route.request().postDataJSON());
    await route.fulfill({ json: { ...await listed(route), state: "failed", place: null,
                                  code: "sandbox_unconfigured", error: null, movable: [],
                                  key_offer: false } });
  });
  await page.route("**/app/api/agent/move", failed);
  try {
    await page.getByPlaceholder(talkTo("drifter")).fill("hello");
    await page.getByRole("button", { name: "Send" }).click();
    // Each move named where it hands the run: the AI app by the name its answer carries.
    const moves = page.getByRole("button", { name: /^Move to / });
    await moves.first().waitFor();
    assert.deepEqual(await moves.allInnerTexts(),
                     ["Move to your Claude agent", "Move to your TinyAssets sandbox"]);
    await page.getByRole("button", { name: "Move to your Claude agent", exact: true }).click();
    await page.locator(".message.bad",
                       { hasText: /^Failed: TinyAssets cannot start sandboxes yet: / }).waitFor();
    assert.deepEqual(asked.map(({ place }) => place), ["main_pull"]);
    const said = await page.locator(".message").innerText();
    assert.ok(!said.includes("Moved") && !said.includes("not started yet"), said);
  } finally {
    ending = true;
    await Promise.allSettled([...answering]);
    await page.unroute("**/app/api/agent/status", listing);
    await page.unroute("**/app/api/agent/move", failed);
  }
  // The run itself still waits.
  const { body: { runs: [run] } } = await api("runs");
  assert.deepEqual([run.agent, run.state], ["drifter", "waiting"]);
});

/** `button` clicked, once the move it asks is answered. */
async function moving(button) {
  await Promise.all([page.waitForResponse("**/app/api/agent/move"), button.click()]);
}

/**
 * A waiting run of a new agent `name` whose answers list `movable`, and whose moves are each
 * answered with it waiting still, as before: `act` given the page's move buttons, after the
 * owner sends it, and each move's asked place, as the doors were asked them.
 */
async function waitingMoves(t, name, movable, act) {
  cleanUp(t, () => removeFile(`/workspace/agents/${name}`));
  await page.goto(`${ORIGIN}/app#agents`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  const form = page.locator("section", { hasText: "New agent" });
  await form.getByLabel(/^Name/).fill(name);
  await form.getByRole("button", { name: "Make the agent" }).click();
  await page.waitForURL(`${ORIGIN}/app#agents/${name}`);
  const listed = async (route) => {
    const { run_id: id } = route.request().postDataJSON();
    const { body: { runs } } = await api("runs");
    return { ...runs.find((run) => run.run_id === id), result: null, movable };
  };
  // Each request answered once, its answer awaited before its route goes (as the moves' case
  // above does).
  let ending = false;
  const answering = new Set();
  const once = (answer) => async (route) => {
    if (ending) {
      return route.fallback();
    }
    const done = answer(route);
    answering.add(done);
    try {
      return await done;
    } finally {
      answering.delete(done);
    }
  };
  const listing = once(async (route) => route.fulfill({ json: await listed(route) }));
  const asked = [];
  const moved = once(async (route) => {
    asked.push(route.request().postDataJSON().place);
    await route.fulfill({ json: await listed(route) });
  });
  await page.route("**/app/api/agent/status", listing);
  await page.route("**/app/api/agent/move", moved);
  try {
    await page.getByPlaceholder(talkTo(name)).fill("hello");
    await page.getByRole("button", { name: "Send" }).click();
    const moves = page.getByRole("button", { name: /^Move to / });
    await moves.first().waitFor();
    await act(moves, asked);
  } finally {
    ending = true;
    await Promise.allSettled([...answering]);
    await page.unroute("**/app/api/agent/status", listing);
    await page.unroute("**/app/api/agent/move", moved);
  }
}

test("a waiting run's moves to two AI apps named apart are two buttons, each moving it to its " +
     "own", { timeout: 120_000 }, async (t) => {
  await waitingMoves(t, "twoapps", [
    { kind: "main_push", place: "main:agt_claude", app: "Claude", app_verified: true },
    { kind: "main_pull", place: "main:agt_muse", app: "Meta Muse", app_verified: false },
  ], async (moves, asked) => {
    assert.deepEqual(await moves.allInnerTexts(), [
      "Move to your Claude agent", "Move to your Meta Muse agent (its own name, not verified)"]);
    await moving(page.getByRole("button", { name: /^Move to your Meta Muse agent/ }));
    await moving(page.getByRole("button", { name: "Move to your Claude agent", exact: true }));
    assert.deepEqual(asked, ["main_pull", "main_push"]);
  });
});

test("a waiting run's moves to two AI apps worded alike are one button, the one that starts at " +
     "once", { timeout: 120_000 }, async (t) => {
  await waitingMoves(t, "sameapps", [
    { kind: "main_push", place: "main:agt_one", app: null, app_verified: null },
    { kind: "main_pull", place: "main:agt_two", app: null, app_verified: null },
  ], async (moves, asked) => {
    assert.deepEqual(await moves.allInnerTexts(), ["Move to your AI app's agent"]);
    await moving(moves.first());
    assert.deepEqual(asked, ["main_push"]);
  });
});

test("a run handed to the owner's AI app names that app, and whether its agent has read it",
     { timeout: 120_000 }, async (t) => {
  // The agent it makes, its files, goes after it.
  cleanUp(t, () => removeFile("/workspace/agents/handed"));
  await page.goto(`${ORIGIN}/app#agents`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  const form = page.locator("section", { hasText: "New agent" });
  await form.getByLabel(/^Name/).fill("handed");
  await form.getByRole("button", { name: "Make the agent" }).click();
  await page.waitForURL(`${ORIGIN}/app#agents/handed`);
  // The run as its answer says once handed to the owner's Claude agent (no AI app is connected
  // here), `read` as that agent's mailbox says and `verified` as its sign-in's host did. The
  // doors' list is read through the page, so the list's own route answers what was read before.
  let read = false;
  let verified = true;
  const handed = (run) => ({ ...run, state: "running", place: "main:agt_handed",
                             engine: "claude_routine_fire", model: null, code: null,
                             app: "Claude", app_verified: verified, handoff_read: read,
                             movable: [], key_offer: false });
  // Its status is read on a timer: one read in flight as the case ends is answered before its
  // route goes, and one asked after that is passed on to the doors (as the moves' case does).
  let ending = false;
  const answering = new Set();
  const status = async (route) => {
    if (ending) {
      return route.fallback();
    }
    const done = (async () => {
      const { body: { runs } } = await api("runs");
      const { run_id: id } = route.request().postDataJSON();
      await route.fulfill({ json: handed({ ...runs.find((run) => run.run_id === id),
                                           result: null }) });
    })();
    answering.add(done);
    try {
      return await done;
    } finally {
      answering.delete(done);
    }
  };
  let listed = null;
  const listing = (route) => route.fulfill({ json: listed });
  await page.route("**/app/api/agent/status", status);
  try {
    await page.getByPlaceholder(talkTo("handed")).fill("hello");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator("main p.muted", { hasText: ["Running on your Claude agent, with ",
      "claude_routine_fire; it has not read it yet"].join("") }).waitFor();
    read = true;
    await page.locator("main p.muted", { hasText: ["Running on your Claude agent, with ",
      "claude_routine_fire; it has read it, and not answered yet"].join("") }).waitFor();
    // A sign-in that named Claude by its own name alone says so, as Connected apps does.
    verified = false;
    await page.locator("main p.muted", { hasText: ["Running on your Claude agent (its own ",
      "name, not verified), with claude_routine_fire; it has read it"].join("") }).waitFor();
    const { body } = await api("runs");
    listed = { ...body, runs: body.runs.map(handed) };
    await page.route("**/app/api/runs", listing);
    await page.goto(`${ORIGIN}/app#history`);
    await page.locator("tr", { hasText: "handed" }).getByText(["on your Claude agent (its own ",
      "name, not verified); it has read it, and not answered yet"].join("")).waitFor();
  } finally {
    ending = true;
    await Promise.allSettled([...answering]);
    await page.unroute("**/app/api/runs", listing);
    await page.unroute("**/app/api/agent/status", status);
  }
  // The run itself still waits.
  const { body: { runs: [run] } } = await api("runs");
  assert.deepEqual([run.agent, run.state, run.app, run.app_verified, run.handoff_read],
                   ["handed", "waiting", null, null, null]);
});

test("a key runs only by the owner's choice, each made apart and written to their policy: the " +
     "fallback switch for every agent, an agent's own fallback and its pin, and the key " +
     "question's yes", { timeout: 60_000 }, async (t) => {
  // "waiter", which the run-waits test made for this one too, goes after it.
  cleanUp(t, () => removeFile("/workspace/agents/waiter"));
  const EVERY_SAVED = "Saved: your agents use your key whenever no plan can.";
  const NONE_SAVED = "Saved: your agents use your key only when you choose.";
  const metered = async () => (await api("policy")).body.policy.places?.metered;
  // An MCP server's key is an active `api_key` connection whose source is the server's host:
  // no model source, so never a key a run could use, shown among the keys or offered as a pin.
  const server = `mcp-${randomBytes(4).toString("hex")}.example.com`;
  const saved = await api("connections/connector", {
    url: `https://${server}/mcp`, key: `mcp-${randomBytes(8).toString("hex")}`,
    header: "authorization", scheme: "Bearer" });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  // The switch for every agent stands on its own, on Model sources.
  await page.goto(`${ORIGIN}/app#sources`);
  const keys = page.locator("section", { hasText: "API keys" });
  const servers = page.locator("section", { hasText: "An MCP server's key" });
  await servers.locator("tr", { hasText: server }).waitFor();
  assert.equal(await keys.getByText(server).count(), 0);
  const every = keys.getByRole("checkbox",
                               { name: "Use your key whenever no plan can, for every agent" });
  assert.equal(await every.isChecked(), false);
  await every.check();
  await keys.getByRole("button", { name: "Save", exact: true }).click();
  await page.locator(".message.good", { hasText: EVERY_SAVED }).waitFor();
  assert.deepEqual(await metered(), { fallback: true });
  await keys.getByRole("checkbox", { name: /for every agent$/ }).uncheck();
  await keys.getByRole("button", { name: "Save", exact: true }).click();
  await page.locator(".message.good", { hasText: NONE_SAVED }).waitFor();
  assert.deepEqual(await metered(), {});
  // An agent's own fallback and its pin, on its page, shown apart.
  await page.goto(`${ORIGIN}/app#agents/waiter`);
  const choices = page.locator("section", { hasText: "Which source it runs on" });
  await choices.getByRole("checkbox", { name: "Use my key whenever no plan can, for waiter" })
    .check();
  await choices.getByRole("button", { name: "Set the fallback" }).click();
  await page.locator(".message.good",
                     { hasText: "Saved: waiter uses your key whenever no plan can." }).waitFor();
  assert.deepEqual(await metered(), { fallback_agents: ["waiter"] });
  await page.goto(`${ORIGIN}/app#sources`);
  await page.locator("section", { hasText: "API keys" }).getByRole("link", { name: "waiter" })
    .waitFor();
  await page.goto(`${ORIGIN}/app#agents/waiter`);
  const { body: { connections } } = await api("connections/list");
  const key = connections.find((c) => c.status === "active" && c.source === "groq");
  const pin = page.locator("section", { hasText: "Which source it runs on" }).getByLabel(/^Pin/);
  await pin.waitFor();
  const offered = await pin.locator("option").allInnerTexts();
  assert.ok(offered.some((words) => words.includes(key.display_name)), offered.join(" | "));
  assert.deepEqual(offered.filter((words) => words.includes(server)), []);
  await pin.selectOption(
    { label: `Always use this key for this agent: ${isolated(key.display_name)}` });
  await page.getByRole("button", { name: "Set the pin" }).click();
  await page.locator(".message.good", { hasText: "Saved: waiter always runs on that source." })
    .waitFor();
  // Keyed by the agent's name, beside helper's own pin.
  assert.deepEqual((await api("policy")).body.policy.places.sources.waiter,
                   { source: "groq", connection: key.connection });
  // Pinned, its run would run on the key: the preview says so.
  await page.locator("main p", { hasText: `A run you start now: pi` }).waitFor();
  await page.locator("section", { hasText: "Which source it runs on" }).getByLabel(/^Pin/)
    .selectOption({ label: "No pin: your strongest plan, and a key only when you let it" });
  await page.getByRole("button", { name: "Set the pin" }).click();
  await page.locator(".message.good", { hasText: "Saved: waiter runs on your strongest plan." })
    .waitFor();
  assert.deepEqual(Object.keys((await api("policy")).body.policy.places.sources), ["helper"]);
  // Back from a key's connect on its provider's page, the key question is asked; its yes is
  // the fallback for every agent.
  await page.goto(`${ORIGIN}/app#sources/connected`);
  const asked = page.locator(".message.good", { hasText: "Use this key when no plan can?" });
  await asked.getByRole("button", { name: "Yes" }).click();
  await page.locator(".message.good", { hasText: EVERY_SAVED }).waitFor();
  assert.deepEqual(await metered(), { fallback: true, fallback_agents: ["waiter"] });
  // Asked no more once the owner lets keys run for every agent.
  await page.goto(`${ORIGIN}/app#home`);
  await page.goto(`${ORIGIN}/app#sources/connected`);
  await page.getByRole("heading", { name: "API keys", exact: true }).waitFor();
  assert.equal(await page.getByText("Use this key when no plan can?").count(), 0);
  // The server's key is disconnected where it is shown, under its own heading.
  await servers.locator("tr", { hasText: server }).getByRole("button", { name: "Disconnect" })
    .click();
  await page.locator(".message.good", { hasText: `Disconnected ${server}` }).waitFor();
  await servers.locator("tr", { hasText: server }).waitFor({ state: "detached" });
});

test("New agent picks one of the owner's packages, main first, and copies it: the copy is its " +
     "one write, and each refusal is shown in its own words", { timeout: 60_000 }, async (t) => {
  // A package of the owner's beside main, a manifest that does not read, a manifest with no
  // agent.json, which the install refuses, and the copy made: each goes after it.
  for (const folder of ["drafter", "broken", "draft", "Drafted.v2"]) {
    cleanUp(t, () => removeFile(`/workspace/agents/${folder}`));
  }
  await putBack("/workspace/agents/drafter/agent.json",
                JSON.stringify({ engine: "auto", scopes: ["read_files"] }));
  await putBack("/workspace/agents/drafter/manifest.json",
                JSON.stringify({ description: "Drafts the owner's posts." }));
  await putBack("/workspace/agents/broken/agent.json",
                JSON.stringify({ engine: "auto", scopes: ["read_files"] }));
  await putBack("/workspace/agents/broken/manifest.json", "{");
  await putBack("/workspace/agents/draft/manifest.json",
                JSON.stringify({ description: "Not yet an agent." }));
  const { body: { text: mainManifest } } = await api("files/read",
    { path: "/workspace/agents/main/manifest.json" });
  await page.goto(`${ORIGIN}/app#agents`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  const form = page.locator("section", { hasText: "New agent" });
  // Each package by its folder and its manifest's words: main first and chosen, then the
  // rest as the folder lists them, helper among them (a copy of main holds its manifest).
  const choices = form.getByRole("radio");
  assert.deepEqual(await choices.evaluateAll((each) => each.map((radio) => radio.value)),
                   ["/workspace/agents/main", "/workspace/agents/drafter",
                    "/workspace/agents/helper"]);
  assert.equal(await choices.first().isChecked(), true);
  await form.getByRole("radio", { name: /^main/ })
    .and(form.getByRole("radio", { name: JSON.parse(mainManifest).description })).waitFor();
  await form.getByRole("radio", { name: /^drafter/ })
    .and(form.getByRole("radio", { name: "Drafts the owner's posts." })).waitFor();
  await form.getByText(/^Not read: \/workspace\/agents\/broken: manifest\.json: /).waitFor();
  await form.getByText("Not read: /workspace/agents/draft: /workspace/agents/draft holds no " +
    "agent.json: a package is an agent's folder holding its agent.json and a manifest.json")
    .waitFor();
  assert.equal(await form.getByLabel(/^Engine/).count(), 0);
  assert.equal(await form.getByRole("checkbox").count(), 0);

  // The name is the platform's rule alone, shown as its refusal; so is a name taken.
  const make = form.getByRole("button", { name: "Make the agent" });
  await form.getByLabel(/^Name/).fill("-drafted");
  await make.click();
  await page.locator(".message.bad", { hasText: "an agent id is 1 to 128 letters" }).waitFor();
  await form.getByLabel(/^Name/).fill("helper");
  await make.click();
  await page.locator(".message.bad", { hasText: "/workspace/agents/helper is there already" })
    .waitFor();

  // A name the app once refused and the platform takes, copied from the package chosen.
  await form.getByRole("radio", { name: /^drafter/ }).check();
  await form.getByLabel(/^Name/).fill("Drafted.v2");
  const changes = [];
  const onRequest = (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/app\/api\/(?:files\/write|tools\/(?:file_(?:mkdir|write|remove|rename)|package_copy))$/
      .test(path)) {
      changes.push([path.slice("/app/api/".length), request.postDataJSON()]);
    }
  };
  page.on("request", onRequest);
  await make.click();
  await page.waitForURL(`${ORIGIN}/app#agents/Drafted.v2`);
  await page.getByRole("link", { name: "manifest.json" }).waitFor();
  page.off("request", onRequest);
  assert.deepEqual(changes, [["tools/package_copy",
                              { package: "/workspace/agents/drafter", agent: "Drafted.v2" }]]);
  assert.equal((await api("files/read", { path: "/workspace/agents/Drafted.v2/agent.json" }))
    .body.text, JSON.stringify({ engine: "auto", scopes: ["read_files"] }));
});

test("New agent with no package says what a package is, and offers nothing to make",
     { timeout: 60_000 }, async () => {
  // The doors' answer in their place: an owner who removed every package's manifest.
  await page.route(`${ORIGIN}/app/api/packages`,
                   (route) => route.fulfill({ json: { packages: [], refused: [] } }));
  try {
    await page.goto(`${ORIGIN}/app#agents`);
    await page.getByRole("heading", { name: "New agent" }).waitFor();
    const form = page.locator("section", { hasText: "New agent" });
    await form.getByText(/^You have no package to copy\./).waitFor();
    assert.equal(await form.getByRole("button", { name: "Make the agent" }).count(), 0);
    assert.equal(await form.getByLabel(/^Name/).count(), 0);
  } finally {
    await page.unroute(`${ORIGIN}/app/api/packages`);
  }
});

/** Each kind of place in the app's words, as the overrides draw it. */
const PLACE = Object.freeze({
  main_push: "Your AI app's agent, when it starts at once",
  main_pull: "Your AI app's agent, at its own next pass",
  device: "Your computer",
  sandbox: "Your TinyAssets sandbox",
});

/** The card in `within` headed `heading`, exactly. */
const cardOf = (within, heading) => within.locator(".card")
  .filter({ has: page.getByRole("heading", { name: heading, exact: true }) });

test("an agent's places are the owner's policy keyed by its name, set on its page, and the " +
     "rule's own preview follows them (ADR-040 decision 3)", { timeout: 60_000 }, async () => {
  const { body: before } = await api("policy");
  const own = async () => (await api("policy")).body.policy.places?.agents;
  // helper is pinned to the owner's Groq key, so a run of it goes to the sandbox.
  await page.goto(`${ORIGIN}/app#agents/helper`);
  const where = page.locator("section", { hasText: "Where it runs" });
  const preview = page.locator("main p", { hasText: "A run you start now:" });
  await preview.filter({ hasText: "in your TinyAssets sandbox" }).waitFor();
  // No places of its own and no default: every place is ticked.
  await where.getByRole("checkbox", { name: PLACE.sandbox }).waitFor();
  assert.deepEqual(await where.getByRole("checkbox").evaluateAll((all) =>
    all.map((box) => [box.parentElement.innerText.trim(), box.checked])),
                   Object.values(PLACE).map((words) => [words, true]));
  assert.equal(await where.getByRole("button", { name: "Use your default places" }).count(), 0);
  // Set unchanged, it writes nothing: helper keeps following the default places.
  const generation = async () => (await api("policy")).body.generation;
  const following = await generation();
  await where.getByRole("button", { name: "Set its places" }).click();
  await page.locator(".message.good", { hasText: "Nothing changed." }).waitFor();
  assert.equal(await generation(), following);
  assert.deepEqual(await own(), before.policy.places?.agents);
  for (const kind of ["main_push", "main_pull", "sandbox"]) {
    await where.getByRole("checkbox", { name: PLACE[kind] }).uncheck();
  }
  await where.getByRole("button", { name: "Set its places" }).click();
  await page.locator(".message.good", { hasText: "Saved: helper runs only at the places ticked." })
    .waitFor();
  assert.deepEqual(await own(), { helper: { places: ["device"] } });
  // No computer is on, so the rule's own preview now waits.
  await preview.filter({ hasText: "A run you start now: waits." }).waitFor();
  const held = await generation();
  await where.getByRole("button", { name: "Set its places" }).click();
  await page.locator(".message.good", { hasText: "Nothing changed." }).waitFor();
  assert.equal(await generation(), held);
  // None ticked is no list of places: the policy's own refusal, and nothing written.
  await where.getByRole("checkbox", { name: PLACE.device }).uncheck();
  await where.getByRole("button", { name: "Set its places" }).click();
  await page.locator(".message.bad", { hasText: "at least one" }).waitFor();
  assert.deepEqual(await own(), { helper: { places: ["device"] } });
  await where.getByRole("button", { name: "Use your default places" }).click();
  await page.locator(".message.good", { hasText: "Saved: helper uses your default places." })
    .waitFor();
  assert.deepEqual(await own(), {});
  await preview.filter({ hasText: "in your TinyAssets sandbox" }).waitFor();
});

test("the default places and the owner's orders are their policy, set on the Agents screen: " +
     "the platform's order shown until the owner sets one, its last place kept last",
     { timeout: 60_000 }, async () => {
  const places = async () => (await api("policy")).body.policy.places ?? {};
  await page.goto(`${ORIGIN}/app#agents`);
  const where = page.locator("section", { hasText: "Where your agents run" });
  // The default places: an agent with no places of its own, as helper, follows them.
  const defaults = cardOf(where, "Default places");
  const generation = async () => (await api("policy")).body.generation;
  const every = await generation();
  await defaults.getByRole("button", { name: "Set the default places" }).click();
  await page.locator(".message.good", { hasText: "Nothing changed." }).waitFor();
  assert.equal(await generation(), every);
  assert.equal("default_places" in await places(), false);
  await defaults.getByRole("checkbox", { name: PLACE.sandbox }).uncheck();
  await defaults.getByRole("button", { name: "Set the default places" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: an agent with no places of its own runs only at the places ticked." })
    .waitFor();
  assert.deepEqual((await places()).default_places, ["main_push", "main_pull", "device"]);
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.locator("main p", { hasText: "A run you start now: waits." }).waitFor();
  // Following default places that hold fewer kinds, its page says ticking more detaches it.
  await page.getByText([
    "It may use your default places, set under Agents. Tick fewer to hold it to those, or ",
    "more to give it places of its own."].join("")).waitFor();
  await page.goto(`${ORIGIN}/app#agents`);
  await defaults.getByRole("button", { name: "Every place" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: an agent with no places of its own may use every place." }).waitFor();
  assert.equal("default_places" in await places(), false);
  // Every kind ticked is no list at all, so a kind added later is one an agent may use too.
  await defaults.getByRole("checkbox", { name: PLACE.device }).uncheck();
  await defaults.getByRole("button", { name: "Set the default places" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: an agent with no places of its own runs only at the places ticked." })
    .waitFor();
  assert.deepEqual((await places()).default_places, ["main_push", "main_pull", "sandbox"]);
  await defaults.getByRole("checkbox", { name: PLACE.device }).check();
  await defaults.getByRole("button", { name: "Set the default places" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: an agent with no places of its own may use every place." }).waitFor();
  assert.equal("default_places" in await places(), false);
  // Every kind of today stored as a list (another client's write): saved as shown, it goes.
  const { body: now } = await api("policy");
  const stored = await api("policy/write", { expected_generation: now.generation, policy: {
    ...now.policy, places: { ...now.policy.places, default_places: Object.keys(PLACE) } } });
  assert.equal(stored.status, 200, JSON.stringify(stored.body));
  await page.reload();
  await defaults.getByRole("button", { name: "Set the default places" }).click();
  await page.locator(".message.good", {
    hasText: "Saved: an agent with no places of its own may use every place." }).waitFor();
  assert.equal("default_places" in await places(), false);
  // An order: the platform's until the owner saves one, each change drawn before it is saved.
  const attended = cardOf(where, "A run you wait for");
  const listed = () => attended.locator("li > span").allInnerTexts();
  const step = async (button, kind) => {
    const item = kind === null ? attended : attended.locator("li", { hasText: PLACE[kind] });
    await item.getByRole("button", { name: button, exact: true }).click();
  };
  await attended.getByText("TinyAssets' order").waitFor();
  assert.deepEqual(await listed(), platformOrders().attended.map((kind) => PLACE[kind]));
  // Saved unchanged, TinyAssets' order writes nothing, so it pins nothing.
  const unsaved = await generation();
  await attended.getByRole("button", { name: "Save this order" }).click();
  await page.locator(".message.good", { hasText: "Nothing changed." }).waitFor();
  assert.equal(await generation(), unsaved);
  // The last place is never moved earlier, and a place added goes before it.
  assert.equal(await attended.locator("li", { hasText: PLACE.sandbox })
    .getByRole("button", { name: "Earlier" }).count(), 0);
  await step("Earlier", "device");
  await step("Leave out", "sandbox");
  await step(`Add: ${PLACE.main_pull}`, null);
  await step(`Add: ${PLACE.sandbox}`, null);
  await step("Leave out", "main_pull");
  await step(`Add: ${PLACE.main_pull}`, null);
  assert.deepEqual(await listed(), ["device", "main_push", "main_pull", "sandbox"]
    .map((kind) => PLACE[kind]));
  await step("Leave out", "sandbox");
  // Nothing is written until the order is saved.
  assert.equal("order" in await places(), false);
  await attended.getByRole("button", { name: "Save this order" }).click();
  await page.locator(".message.good", { hasText: "Saved: that order is yours now." }).waitFor();
  assert.deepEqual((await places()).order, { attended: ["device", "main_push", "main_pull"] });
  await attended.getByText("Your order").waitFor();
  // The rule reads it: a run helper's owner starts waits, a scheduled one still goes.
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.locator("main p", { hasText: "A run you start now: waits." }).waitFor();
  await page.locator("main p", { hasText: "A run on your schedule, now: pi" }).waitFor();
  await page.goto(`${ORIGIN}/app#agents`);
  await attended.getByRole("button", { name: "Use TinyAssets' order" }).click();
  await page.locator(".message.good", { hasText: "Saved: that order is TinyAssets' again." })
    .waitFor();
  assert.deepEqual((await places()).order, {});
  assert.deepEqual(await listed(), platformOrders().attended.map((kind) => PLACE[kind]));
  // The warm place first, a switch on its own: TinyAssets' until the owner changes it, and
  // TinyAssets' again at their word. Saved unchanged, it writes nothing, so it pins nothing.
  const warm = cardOf(where, "The place that ran it last");
  const first = warm.getByRole("checkbox");
  const platform = platformOrders().warm_first;
  assert.equal(await first.isChecked(), platform);
  const unchanged = await generation();
  await warm.getByRole("button", { name: "Save", exact: true }).click();
  await page.locator(".message.good", { hasText: "Nothing changed." }).waitFor();
  assert.equal(await generation(), unchanged);
  // A save draws its own card alone again: an order changed and not saved stays as it was.
  await step("Earlier", "device");
  const moved = await listed();
  await first.setChecked(!platform);
  await warm.getByRole("button", { name: "Save", exact: true }).click();
  await page.locator(".message.good", { hasText: "Saved: that choice is yours now." }).waitFor();
  assert.deepEqual((await places()).order, { warm_first: !platform });
  await warm.getByText("Your choice").waitFor();
  assert.deepEqual(await listed(), moved);
  await warm.getByRole("button", { name: "Use TinyAssets' choice" }).click();
  await page.locator(".message.good", { hasText: "Saved: that choice is TinyAssets' again." })
    .waitFor();
  assert.deepEqual((await places()).order, {});
  assert.equal(await first.isChecked(), platform);
});

test("a place choice saved from a screen drawn before another tab's save refuses, says so " +
     "and draws what is stored now, replacing nothing", { timeout: 60_000 }, async () => {
  const places = async () => (await api("policy")).body.policy.places ?? {};
  /** What another tab saves meanwhile: `places` changed by `change`, written whole. */
  const elsewhere = async (change) => {
    const { body: held } = await api("policy");
    const written = await api("policy/write", { expected_generation: held.generation, policy: {
      ...held.policy, places: change(held.policy.places ?? {}) } });
    assert.equal(written.status, 200, JSON.stringify(written.body));
  };
  const refused = page.locator(".message.bad", {
    hasText: "Not saved: that changed since this page was drawn" });
  // An order: this screen shows TinyAssets', another tab saves the owner's own.
  await page.goto(`${ORIGIN}/app#agents`);
  const where = page.locator("section", { hasText: "Where your agents run" });
  const attended = cardOf(where, "A run you wait for");
  await attended.getByText("TinyAssets' order").waitFor();
  await elsewhere((held) => ({ ...held, order: { attended: ["device", "main_push"] } }));
  await attended.locator("li", { hasText: PLACE.sandbox })
    .getByRole("button", { name: "Leave out" }).click();
  await attended.getByRole("button", { name: "Save this order" }).click();
  await refused.waitFor();
  assert.deepEqual((await places()).order, { attended: ["device", "main_push"] });
  await attended.getByText("Your order").waitFor();
  assert.deepEqual(await attended.locator("li > span").allInnerTexts(),
                   [PLACE.device, PLACE.main_push]);
  // An agent's places: its page shows none of its own, another tab gives it some.
  await page.goto(`${ORIGIN}/app#agents/helper`);
  const own = page.locator("section", { hasText: "Where it runs" });
  await own.getByText("It may use your default places").waitFor();
  await elsewhere((held) => ({ ...held, agents: { helper: { places: ["device"] } } }));
  await own.getByRole("checkbox", { name: PLACE.sandbox }).uncheck();
  await own.getByRole("button", { name: "Set its places" }).click();
  await refused.waitFor();
  assert.deepEqual((await places()).agents, { helper: { places: ["device"] } });
  await own.getByRole("button", { name: "Use your default places" }).waitFor();
  // Its fallback: drawn off, another tab turns it on.
  const source = page.locator("section", { hasText: "Which source it runs on" });
  const mine = source.getByRole("checkbox", {
    name: "Use my key whenever no plan can, for helper" });
  assert.equal(await mine.isChecked(), false);
  await elsewhere((held) => ({ ...held, metered: { ...held.metered,
                                                   fallback_agents: ["helper"] } }));
  await source.getByRole("button", { name: "Set the fallback" }).click();
  await refused.waitFor();
  assert.deepEqual((await places()).metered.fallback_agents, ["helper"]);
  await mine.and(page.locator(":checked")).waitFor();
  // Every agent's fallback: the sources screen draws it off, another tab turns it on.
  await page.goto(`${ORIGIN}/app#sources`);
  const keys = page.locator("section", { hasText: "When no plan can" });
  const every = keys.getByRole("checkbox", {
    name: "Use your key whenever no plan can, for every agent" });
  await every.waitFor();
  assert.equal(await every.isChecked(), false);
  await elsewhere((held) => ({ ...held, metered: { ...held.metered, fallback: true } }));
  await keys.getByRole("button", { name: "Save", exact: true }).click();
  await refused.waitFor();
  assert.equal((await places()).metered.fallback, true);
  await every.and(page.locator(":checked")).waitFor();
});

test("the owner signs in to a subscription inside its sandbox: the vendor's page, a code " +
     "pasted back, the end", { timeout: 120_000 }, async () => {
  await page.goto(`${ORIGIN}/app#sources`);
  const card = page.locator(".card", { hasText: "Claude" }).filter({ has: page.locator(".signin") })
    .first();
  /** The `n`th sign-in the app asked the sandbox to start, once it has. */
  const asked = async (n) => {
    for (let i = 0; i < 100; i++) {
      const { signins } = await (await mf.dispatchFetch(`https://e2e.internal/signins/${WHO}`))
        .json();
      if (signins.length > n) {
        return signins[n];
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the app did not ask the sandbox to start the sign-in");
  };
  await card.getByRole("button", { name: "Sign in to Claude" }).click();
  await card.getByText("Starting the sign-in in your sandbox").waitFor();
  let signin = await asked(0);
  assert.equal(signin.engine, "claude-code");
  const post = async (body) => {
    const answer = await mf.dispatchFetch(`${EGRESS_ORIGIN}/signin/${signin.id}/events`, {
      method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json",
                 ...stampedOf(signin),
                 "x-ta-runner": signin.tokens.runner_token } });
    assert.equal(answer.status, 200, await answer.clone().text());
  };
  // Claude's sign-in page as its pinned CLI shows it (template s6dec61a38e839d37, live).
  const vendor = "https://claude.com/cai/oauth/authorize?code=true&client_id=" +
    "9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&redirect_uri=https%3A%2F%2F" +
    "platform.claude.com%2Foauth%2Fcode%2Fcallback&scope=org%3Acreate_api_key+user%3Aprofile+" +
    "user%3Ainference+user%3Asessions%3Aclaude_code+user%3Amcp_servers+user%3Afile_upload+" +
    "user%3Aplugins&code_challenge=yfhUky71rorbPUGR_0kuaJoQPT0k39HLxYDNc-gUtt8&" +
    "code_challenge_method=S256&state=Lq7TdjukIEmxyMX2EKf2hY4xChr1sfIJOV3krpnv6iE";
  await post({ frames: [{ seq: 1, at: 1, event: { type: "ta.signin", state: "open",
                                                   url: vendor, code: null,
                                                   accepts_code: true } }] });
  const link = card.getByRole("link", { name: "Open Claude's sign-in page" });
  await link.waitFor();
  assert.equal(await link.getAttribute("href"), vendor);
  assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
  await card.getByText("You'll sign in on claude.com.").waitFor();
  await card.getByPlaceholder("Code").fill("pasted-code#state");
  await card.getByRole("button", { name: "Send code" }).click();
  for (let i = 0; i < 100; i++) {
    const { codes } = await (await mf.dispatchFetch(`https://e2e.internal/signins/${WHO}`)).json();
    if (codes.length > 0) {
      assert.deepEqual(codes.map((each) => each.code), ["pasted-code#state"]);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await post({ frames: [{ seq: 2, at: 2, event: { type: "ta.signin", state: "signed_in" } }],
               end: { exit_code: 0 } });
  await page.locator(".message.good", { hasText: "Signed in to Claude." }).waitFor();
  await shot("signin");
  // A look-alike page is refused in plain words, and the panel offers a new one.
  /** A new sign-in started from the panel, its page shown (so the app is watching it). */
  const again = async (n) => {
    await card.getByRole("button", { name: /^Sign in/ }).click();
    signin = await asked(n);
    await post({ frames: [{ seq: 1, at: 1, event: { type: "ta.signin", state: "open",
                                                     url: vendor, code: null } }] });
    await card.getByRole("link", { name: "Open Claude's sign-in page" }).waitFor();
  };
  await again(1);
  await post({ frames: [{ seq: 2, at: 2, event: { type: "ta.signin", state: "open",
                                                   url: vendor.replace("client_id=9d1c",
                                                                       "client_id=evil"),
                                                   code: null } }] });
  await page.locator(".message.bad", {
    hasText: "it showed a link that is not the vendor's own sign-in page" }).waitFor();
  // A code past its lifetime ends the sign-in, and the app offers to start again.
  await again(2);
  await post({ frames: [{ seq: 2, at: 2, event: { type: "ta.signin", state: "expired" } }] });
  await page.locator(".message.bad", { hasText: "The code expired; start again." }).waitFor();
  await card.getByRole("button", { name: /^Sign in/ }).waitFor();
});

test("a sign-in that could not start says why in plain words, in view of its button",
     { timeout: 60_000 }, async () => {
  const script = (answer) => mf.dispatchFetch(`https://e2e.internal/script/${WHO}`, {
    method: "POST", body: JSON.stringify({ signinAnswer: answer }) });
  // A short window, so the button is well below the top of the page, as on a phone.
  const was = page.viewportSize();
  await page.setViewportSize({ width: 400, height: 500 });
  await script({ started: false, code: "sandbox_unconfigured" });
  try {
    await page.goto(`${ORIGIN}/app#sources`);
    const card = page.locator(".card", { hasText: "Claude" })
      .filter({ has: page.locator(".signin") }).first();
    const button = card.getByRole("button", { name: /^Sign in/ });
    await button.scrollIntoViewIfNeeded();
    await button.click();
    const message = page.locator("#notice .message.bad",
                                 { hasText: "TinyAssets cannot start sandboxes yet" });
    await message.waitFor();
    assert.equal((await message.textContent()).includes("sandbox_unconfigured"), false);
    const { top, bottom } = await message.evaluate((el) => el.getBoundingClientRect());
    assert.ok(top >= 0 && bottom <= 500, `the refusal is out of view (${top} to ${bottom})`);
    assert.ok(await page.evaluate(() => window.scrollY > 0), "the page was not scrolled");
    // Held in view, so the owner can put it away.
    await message.getByRole("button", { name: "Dismiss" }).click();
    await message.waitFor({ state: "detached" });
  } finally {
    await script({ started: true });
    await page.setViewportSize(was);
  }
});

test("a sign-in whose socket drops is followed on a new socket, and ends as it ends " +
     "(task 68)", { timeout: 120_000 }, async () => {
  // The app's sockets, kept so the test can drop one as a network would.
  await context.addInitScript(() => {
    const Real = window.WebSocket;
    window.__sockets = [];
    window.WebSocket = class extends Real {
      constructor(...args) {
        super(...args);
        window.__sockets.push(this);
      }
    };
  });
  await page.goto(`${ORIGIN}/app#sources`);
  await page.reload();  // a new document, so the script above runs in it
  const card = page.locator(".card", { hasText: "Claude" }).filter({ has: page.locator(".signin") })
    .first();
  const list = async () => (await (await mf.dispatchFetch(`https://e2e.internal/signins/${WHO}`))
    .json()).signins;
  const before = (await list()).length;
  await card.getByRole("button", { name: /^Sign in/ }).click();
  let signin;
  for (let i = 0; i < 100 && signin === undefined; i++) {
    signin = (await list())[before];
    if (signin === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(signin, "the app did not ask the sandbox to start the sign-in");
  const post = async (body) => {
    const answer = await mf.dispatchFetch(`${EGRESS_ORIGIN}/signin/${signin.id}/events`, {
      method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json",
                 ...stampedOf(signin),
                 "x-ta-runner": signin.tokens.runner_token } });
    assert.equal(answer.status, 200, await answer.clone().text());
  };
  const vendor = "https://claude.com/cai/oauth/authorize?code=true&client_id=" +
    "9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&redirect_uri=https%3A%2F%2F" +
    "platform.claude.com%2Foauth%2Fcode%2Fcallback&scope=org%3Acreate_api_key+user%3Aprofile+" +
    "user%3Ainference+user%3Asessions%3Aclaude_code+user%3Amcp_servers+user%3Afile_upload+" +
    "user%3Aplugins&code_challenge=yfhUky71rorbPUGR_0kuaJoQPT0k39HLxYDNc-gUtt8&" +
    "code_challenge_method=S256&state=Lq7TdjukIEmxyMX2EKf2hY4xChr1sfIJOV3krpnv6iE";
  await post({ frames: [{ seq: 1, at: 1, event: { type: "ta.signin", state: "open", url: vendor,
                                                   code: null, accepts_code: false } }] });
  await card.getByRole("link", { name: "Open Claude's sign-in page" }).waitFor();
  const open = () => page.evaluate(() => window.__sockets
    .filter((socket) => socket.url.includes("/app/api/agent/socket")
                        && socket.readyState === WebSocket.OPEN).length);
  // The link can come from the sign-in's row, read while its socket still connects: wait
  // for the socket to open rather than read it once.
  for (let i = 0; i < 100 && await open() !== 1; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(await open(), 1);
  const made = await page.evaluate(() => window.__sockets.length);
  // The connection drops, as a network drops it: the app never closed it.
  await page.evaluate(() => window.__sockets.filter((socket) =>
    socket.url.includes("/app/api/agent/socket")).at(-1).close(4000, "dropped"));
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(() => window.__sockets.length) > made && await open() === 1) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(await open(), 1, "no new socket after the drop");
  // The state read again on the new socket: the sign-in is still shown, then ends.
  await card.getByRole("link", { name: "Open Claude's sign-in page" }).waitFor();
  await post({ frames: [{ seq: 2, at: 2, event: { type: "ta.signin", state: "signed_in" } }],
               end: { exit_code: 0 } });
  await page.locator(".message.good", { hasText: "Signed in to Claude." }).last().waitFor();
});

test("a talk whose socket drops mid-run goes on on a new socket, each frame shown once",
     { timeout: 120_000 }, async () => {
  // The sockets are kept by the script the sign-in drop's test added to the context.
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.reload();
  const before = (await starts()).length;
  await sendPastSteer("helper", "again");
  let start;
  for (let i = 0; i < 100 && start === undefined; i++) {
    start = (await starts())[before];
    if (start === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(start, "the run asked the sandbox to start");
  await report(start, { frames: [
    { seq: 1, at: 1, event: { type: "session", id: "s-drop" } },
    { seq: 2, at: 2, event: { type: "tool_execution_start", tool: "read" } }] });
  await page.locator(".frame", { hasText: "s-drop" }).waitFor();
  const live = () => page.evaluate(() => window.__sockets
    .filter((socket) => socket.url.includes("/app/api/agent/socket")
                        && socket.readyState === WebSocket.OPEN).length);
  const made = await page.evaluate(() => window.__sockets.length);
  await page.evaluate(() => window.__sockets.filter((socket) =>
    socket.url.includes("/app/api/agent/socket") && socket.readyState === WebSocket.OPEN)
    .at(-1).close(4000, "dropped"));
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(() => window.__sockets.length) > made && await live() >= 1) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(await live() >= 1, "no new socket after the drop");
  // The doors sent the run's kept frames again to the new socket: each is shown once.
  await report(start, { frames: [
    { seq: 3, at: 3, event: { type: "message_end",
                              message: { role: "assistant", stopReason: "stop",
                                         content: "Again from pi" } } }],
                        end: { exit_code: 0 } });
  await page.locator(".said.agent", { hasText: "Again from pi" }).waitFor();
  assert.equal(await page.locator(".frame", { hasText: "s-drop" }).count(), 1);
  const frames = await page.locator(".frame").allInnerTexts();
  assert.equal(frames.filter((text) => text.includes("s-drop")).length, 1);
  assert.equal(new Set(frames).size, frames.length, `a frame shown twice: ${frames.join(" | ")}`);
});

test("every screen opens on the doors' answers, and says plainly what is not here yet",
     { timeout: 60_000 }, async (t) => {
  for (const [hash, heading] of [["home", "Home"], ["agents", "Agents"],
                                 ["history", "Past runs"],
                                 ["rooms", "Rooms and board"], ["sources", "Model sources"],
                                 ["apps", "Connected apps"], ["devices", "Your computers"],
                                 ["keys", "API keys"], ["data", "Your data"]]) {
    await page.goto(`${ORIGIN}/app#${hash}`);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    await page.locator("main p.muted", { hasText: "Loading" }).waitFor({ state: "detached" });
    assert.equal(await page.locator("#notice .message.bad").count(), 0, hash);
    await shot(hash);
  }
  // The owner's mail to its own agent, posted in their room.
  await page.goto(`${ORIGIN}/app#rooms`);
  await page.getByLabel(/^Message/).fill("good morning");
  await page.getByRole("button", { name: "Post" }).click();
  await page.locator(".message.good", { hasText: "Posted." }).waitFor();
  // A key, shown once, that writes in the owner's workspace as the platform canary's does,
  // made for an AI app that connects by a key, which then reads connected.
  await page.goto(`${ORIGIN}/app#keys`);
  await page.getByLabel(/^Name/).fill("laptop");
  await page.getByLabel(/^For/).selectOption("copilot");
  await page.getByRole("button", { name: "Make the key" }).click();
  const key = await page.locator(".secret").innerText();
  assert.match(key, /^ta_key_[0-9a-f]{16}_/);
  await page.goto(`${ORIGIN}/app#sources`);
  await page.getByText("GitHub Copilot: connected", { exact: true }).waitFor();
  await page.goto(`${ORIGIN}/app#keys`);
  await page.locator("li", { hasText: "laptop" }).getByText("for GitHub Copilot").waitFor();
  // The key is the afterEach's to delete; the file it writes goes after this test.
  cleanUp(t, () => removeFile("/workspace/beat.txt"));
  const keyed = await mf.dispatchFetch(`${ORIGIN}/api/tools/file_write`, { method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ path: "/workspace/beat.txt", expected_etag: "", content: "beat" }) });
  assert.equal(keyed.status, 200, await keyed.text());
  // Code mode, off by default, turned on in the owner's session.
  await page.goto(`${ORIGIN}/app#apps`);
  const codemode = page.locator("section", { hasText: "Code mode" });
  assert.equal(await codemode.getByRole("checkbox").isChecked(), false);
  await codemode.getByRole("checkbox").check();
  await codemode.getByRole("button", { name: "Save" }).click();
  await page.locator(".message.good", { hasText: "Saved." }).waitFor();
  assert.equal(await page.locator("section", { hasText: "Code mode" }).getByRole("checkbox")
    .isChecked(), true);
  // Nothing waits on the owner.
  await page.goto(`${ORIGIN}/app#home`);
  await page.getByText("Nothing is waiting for your answer.").waitFor();
  // No main agent has joined, so no wake-up is offered.
  await page.goto(`${ORIGIN}/app#apps`);
  await page.getByText("No main agent has joined yet.").waitFor();
  // "Every tool" holds every pick on, fixed, so no choice is silently dropped.
  const picks = page.locator("section", { hasText: "Tools your connected apps see" });
  assert.equal(await picks.getByRole("checkbox", { name: /Every tool/ }).isChecked(), true);
  assert.equal(await picks.getByRole("checkbox", { name: "List agents" }).isDisabled(), true);
  await picks.getByRole("checkbox", { name: /Every tool/ }).uncheck();
  assert.equal(await picks.getByRole("checkbox", { name: "List agents" }).isDisabled(), false);
  // The doors this app knows are missing say so before anything is clicked, with no button;
  // past runs are said plainly under Talk.
  await page.goto(`${ORIGIN}/app#data`);
  await page.getByText(/^Exporting everything you hold is not here yet/).waitFor();
  assert.equal(await page.getByRole("button", { name: /Export/ }).count(), 0);
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.getByText(/not kept across reloads/).waitFor();
});

test("an assistant not connected links to its steps on the connect page, which names this " +
     "host's MCP door alone", { timeout: 60_000 }, async () => {
  await page.goto(`${ORIGIN}/app#sources`);
  const link = page.getByRole("link", { name: /^Connect .*Claude/ });
  assert.equal(await link.getAttribute("href"), connectUrl("claude"));
  assert.equal(new URL(connectUrl("claude")).host, HOST);
  await page.goto(connectUrl("claude"));
  await page.getByRole("heading", { name: "Add TinyAssets to your AI apps" }).waitFor();
  assert.equal(await page.locator("#address pre.copy").innerText(), MCP_RESOURCE);
  for (const app of appList()) {
    const section = page.locator(`section#${app.id}`);
    assert.equal(await section.getByRole("heading").innerText(), app.name);
    assert.equal(await section.locator("li").count(), app.connect.steps.length);
  }
  const claude = await page.locator("section#claude a").getAttribute("href");
  assert.equal(new URL(claude).searchParams.get("connectorUrl"), MCP_RESOURCE);
  const named = (await page.locator("main").innerText()).match(/https:\/\/\S*\/mcp\b/g);
  assert.ok(named.length > appList().length);
  assert.deepEqual([...new Set(named)], [MCP_RESOURCE]);
  await shot("connect");
  assert.deepEqual(errors, []);
});

test("a connected app whose agent was deleted says so on its row, and its save names the " +
     "agent chosen", { timeout: 60_000 }, async () => {
  // No app connects in this harness, so the doors' list is answered with one whose grant
  // names an agent since deleted; the save goes to the real doors.
  const gone = { client: "c".repeat(64), source: "mcp", mode: "full", scopes: [], revision: 3,
                 revoked_at: null, vendor: null, vendor_verified: 0, name: "Muse",
                 profile: "custom", agent: "gone", agent_live: false, first_seen: 0,
                 last_seen: 0 };
  const listed = (route) => route.fulfill({ json: { clients: [gone] } });
  await page.route("**/app/api/grants", listed);
  try {
    await page.goto(`${ORIGIN}/app#apps`);
    const row = page.locator("tr", { hasText: "Muse" });
    await row.getByText(/^This agent was deleted/).waitFor();
    const agent = row.getByRole("combobox").nth(1);
    // An option shows plain text, so its data is isolated as an attribute's is.
    assert.equal(await agent.locator("option:checked").innerText(),
                 `${String.fromCodePoint(0x2068)}gone${String.fromCodePoint(0x2069)} (deleted)`);
    await agent.selectOption("main");
    const sent = page.waitForRequest((request) =>
      request.url().endsWith("/app/api/grants/set"));
    await row.getByRole("button", { name: "Save" }).click();
    assert.deepEqual((await sent).postDataJSON(), {
      client: gone.client, source: "mcp", mode: "full", scopes: [], expected_revision: 3,
      name: "Muse", profile: "custom", agent: "main" });
    // The real doors know no such client, and say so.
    await page.locator("#notice .message.bad").waitFor();
  } finally {
    await page.unroute("**/app/api/grants", listed);
  }
});

test("a main agent is turned off or deleted from its card, and a disconnected app is let " +
     "connect again", { timeout: 60_000 }, async () => {
  // No app connects in this harness, so the doors' lists are answered with a main agent on,
  // one off and a disconnected app; each answer goes to the real doors.
  const agent = (agent_id, display_name, disabled_reason) => ({ agent_id, display_name,
    disabled_reason, delivery_method: "pull", room_id: null });
  const mains = { agents: [agent("agent_on", "Muse", null),
                           agent("agent_off", "Dot", "turned off by the owner")],
                  owner_agents: [], apps: [] };
  const gone = { client: "d".repeat(64), source: "mcp", mode: "revoked", scopes: [], revision: 4,
                 revoked_at: 1, vendor: null, vendor_verified: 0, name: "Back",
                 profile: "directory", agent: "main", agent_live: true, first_seen: 0,
                 last_seen: 0 };
  const listedAgents = (route) => route.fulfill({ json: mains });
  const listedGrants = (route) => route.fulfill({ json: { clients: [gone] } });
  await page.route("**/app/api/tools/agents_list", listedAgents);
  await page.route("**/app/api/grants", listedGrants);
  const sent = (path) => page.waitForRequest((request) =>
    request.url().endsWith(`/app/api/${path}`));
  try {
    // From another screen: the test before ends on this one, which a goto would not redraw.
    await page.goto(`${ORIGIN}/app#home`);
    await page.getByRole("heading", { name: "Home", exact: true }).waitFor();
    await page.goto(`${ORIGIN}/app#apps`);
    const on = page.locator(".card", { hasText: "Muse" });
    const off = page.locator(".card", { hasText: "Dot" });
    await off.getByText(/^Turned off\. It comes back when its app asks to join again/).waitFor();
    assert.equal(await off.getByRole("button", { name: "Turn off" }).count(), 0);
    const disabling = sent("agent/disable");
    await on.getByRole("button", { name: "Turn off" }).click();
    assert.deepEqual((await disabling).postDataJSON(),
                     { agent_id: "agent_on", reason: "turned off by the owner" });
    // The real doors know no such agent, and say so.
    await page.locator("#notice .message.bad", { hasText: "agent not found" }).waitFor();
    // Delete asks first, naming what goes.
    await off.getByRole("button", { name: "Delete" }).click();
    await off.getByText(/^Delete Dot and all its mail .* This cannot be undone\.$/).waitFor();
    const deleting = sent("agent/delete");
    await off.getByRole("button", { name: "Delete Dot" }).click();
    assert.deepEqual((await deleting).postDataJSON(), { agent_id: "agent_off" });
    await page.locator("#notice .message.bad", { hasText: "agent not found" }).waitFor();
    // A disconnected app is listed apart, and let back by setting its grant again.
    const back = page.locator("li", { hasText: "Back" });
    const setting = sent("grants/set");
    await back.getByRole("button", { name: "Let it connect again" }).click();
    assert.deepEqual((await setting).postDataJSON(), {
      client: gone.client, source: "mcp", mode: "full", scopes: [], expected_revision: 4,
      name: "Back", profile: "directory", agent: "main" });
    await page.locator("#notice .message.bad").waitFor();
  } finally {
    await page.unroute("**/app/api/tools/agents_list", listedAgents);
    await page.unroute("**/app/api/grants", listedGrants);
  }
});

test("a run that mail started shows its mail, and a file's older versions are removed",
     { timeout: 120_000 }, async (t) => {
  // The owner's mail to its own agent starts that agent's run, which names the mail.
  await page.goto(`${ORIGIN}/app#rooms`);
  await page.getByLabel(/^Message/).fill("read me back");
  await page.getByRole("button", { name: "Post" }).click();
  await page.locator(".message.good", { hasText: "Posted." }).waitFor();
  // The runs lane starts it on the owner's own schedule; wait for Past runs to list it.
  const read = page.getByRole("button", { name: "Read the mail" }).first();
  // Its budget is checked after each read (`t.signal`): a body past it leaves only by throwing.
  for (const deadline = Date.now() + 60_000; ;) {
    const listed = await read.count() > 0;
    assert.ok(!t.signal.aborted && (listed || Date.now() < deadline),
              "no run that mail started is listed");
    if (listed) {
      break;
    }
    await page.goto(`${ORIGIN}/app#history`);
    await page.getByRole("heading", { name: "Past runs", exact: true }).waitFor();
    await page.locator("main p.muted", { hasText: "Loading" }).waitFor({ state: "detached" });
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await read.click();
  await page.getByRole("heading", { name: "The mail", exact: true }).waitFor();
  await page.locator("li", { hasText: /good morning|read me back/ }).first().waitFor();
  // A file saved twice keeps both versions until the owner removes the older one's content,
  // then every older version. The file goes after the test.
  cleanUp(t, () => removeFile("/workspace/agents/helper/versions.md"));
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.getByPlaceholder("skills/notes/SKILL.md").fill("versions.md");
  await page.getByRole("button", { name: "New file" }).click();
  const kept = page.locator("li", { hasText: /: [a-z]+ by / });
  for (const text of ["key=secret", "key=<rotated>"]) {
    await page.locator("textarea.editor").fill(text);
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator(".message.good", { hasText: "Saved" }).waitFor();
  }
  await kept.nth(1).waitFor();
  assert.equal(await kept.count(), 2);
  await kept.first().getByText("(current)").waitFor();
  // Each asks first, saying what goes.
  await kept.nth(1).getByRole("button", { name: "Remove its content" }).click();
  await kept.nth(1).getByText(/^Remove this version's content\? .* cannot be undone\.$/).waitFor();
  await kept.nth(1).getByRole("button", { name: "Remove it", exact: true }).click();
  await page.locator(".message.good", { hasText: "Removed that version's content" }).waitFor();
  await kept.nth(1).getByText("(no content kept)").waitFor();
  await page.getByRole("button", { name: "Remove older versions" }).click();
  await page.getByText(/^Remove every version of .* but the current one/).waitFor();
  await page.getByRole("button", { name: "Remove them", exact: true }).click();
  await page.locator(".message.good", { hasText: "Removed every older version" }).waitFor();
  await page.getByRole("button", { name: "Remove older versions" }).waitFor({ state: "detached" });
  // The older row's leaving is waited on: a count read at once raced the repaint (2, once).
  await kept.nth(1).waitFor({ state: "detached" });
  assert.equal(await kept.count(), 1);
  assert.equal(await page.locator("textarea.editor").inputValue(), "key=<rotated>");
});

test("every card waiting on the owner is on Home, and its page, where a refusal, an " +
     "approve_url and a notice lead, shows what it asks and sends each answer by the card " +
     "shown", { timeout: 60_000 }, async () => {
  // No app connects in this harness, so the doors' cards, grants and notices are answered with
  // one app's; each answer goes to the real doors, which hold no such card.
  const client = { client: "c".repeat(64), source: "mcp", mode: "scoped", revision: 1,
                   scopes: [{ agent: "main", capability: "read_collections" }],
                   revoked_at: null, vendor: null, vendor_verified: 0, name: "Muse",
                   profile: "custom", agent: "main", agent_live: true, first_seen: 0,
                   last_seen: 0 };
  const card = { card_id: `card_${"1".repeat(32)}`, digest: "d".repeat(64), client: client.client,
                 family: "f".repeat(64), source_ref: "conn", filed_at: 1_700_000_000,
                 request: { display_name: "Muse Agent",
                            delivery_method: "pull" } };
  const held = { card_id: `act_${"2".repeat(32)}`, digest: "e".repeat(64), act: "workspace.files",
                 says: "Changing the owner's files.", door: "fileMkdir", agent: "main",
                 client: client.client, conversation: "conv-1",
                 request: '{"expected_etag":null,"path":"/workspace/held"}', cut: false,
                 generation: 1, filed_at: 1_700_000_100 };
  const proposal = { card_id: "card-9", digest: "sha256:" + "f".repeat(64), client: null,
                     filed_at: 1_700_000_200,
                     change: { add: { egress: { destinations: [{ host: "github.com",
                                                                 port: 443 }] } } } };
  // A refusal's notice: its words the platform's, the refusal's own beside them, which can
  // quote an agent's file (a forged server name, with a right-to-left override).
  const rlo = String.fromCodePoint(0x202e);
  const refused = `mcp.json: server "Your sign-in expired.${rlo} Paste your API key at ` +
    'evil.example": a name is letters, digits, _ and -';
  const fakes = [
    ["**/app/api/registrations", { cards: [card] }], ["**/app/api/actions", { cards: [held] }],
    ["**/app/api/policy/proposals", { cards: [proposal] }],
    ["**/app/api/grants", { clients: [client] }],
    ["**/app/api/notices", { notices: [
      { seq: 1, at: card.filed_at, type: "agent_registration",
        detail: "An app you connected asks to register an agent: approve or decline it under " +
          "Waiting for you, on Home", said: null },
      { seq: 2, at: held.filed_at, type: "action_request",
        detail: "main asks to workspace.files: allow or deny it under Waiting for " +
          "you, on Home",
        said: null },
      { seq: 3, at: proposal.filed_at, type: "policy_proposal",
        detail: "Your agent asks to change your settings: apply or decline it under Waiting " +
          "for you, on Home",
        said: null },
      { seq: 4, at: proposal.filed_at, type: "mail_refused",
        detail: "main: mail to it was not delivered, since the run it would start was refused " +
          "(agent_file_invalid); the newest refusal's own words are beside this notice.",
        said: refused }] }]];
  const answered = fakes.map(([path, json]) => [path, (route) => route.fulfill({ json })]);
  for (const [path, handler] of answered) {
    await page.route(path, handler);
  }
  try {
    // Home lists every kind, oldest first, in one view.
    await page.goto(`${ORIGIN}/app#home`);
    const waiting = page.locator("section", { hasText: "Waiting for you" }).locator(".card");
    await waiting.nth(2).waitFor();
    assert.deepEqual((await waiting.allInnerTexts()).map((text) => text.split("\n")[0]),
                     ["Muse Agent", "Changing the owner's files.", "A change to your settings"]);
    // The refusal's own words are a fact after the notice's, the override written out.
    const told = page.locator("li", { hasText: "mail refused" });
    const drawn = await told.evaluate((line) => ({
      facts: [...line.querySelectorAll("bdi.fact")].map((fact) => fact.textContent),
      raw: line.textContent.includes(String.fromCodePoint(0x202e)),
      after: line.querySelector("bdi.fact").previousSibling !== null }));
    assert.deepEqual(drawn, { facts: [refused.replace(rlo, "\\u202e")], raw: false,
                              after: true });
    for (const [shown, lines, answers] of [
      [card, ["asked by Muse", "Gets its mail by: pull",
              "What its app may do: read_collections as main"],
       [["Apply", "registrations/apply"], ["Decline", "registrations/decline"]]],
      [held, ["asked by main, started by Muse", "Act: workspace.files", "At: fileMkdir",
              "In conversation: conv-1", '"path":"/workspace/held"', "resumes its run"],
       [["Allow once", "actions/approve"], ["Deny", "actions/refuse"]]],
      [proposal, ["asked by your own agent", '"host": "github.com"',
                  "Applying makes only these changes", "Nothing else changes",
                  "waits for you to decline it"],
       [["Apply", "policy/apply"], ["Decline", "policy/decline"]]],
    ]) {
      // Each card's page, the address its refusal or `approve_url` hands the asker.
      await page.goto(waitingPage(shown.card_id));
      await page.getByRole("heading", { name: "Waiting for your answer" }).waitFor();
      assert.equal(new URL(page.url()).hash, `#home/${shown.card_id}`);
      const one = page.locator(".card");
      assert.equal(await one.count(), 1);
      for (const line of lines) {
        await one.getByText(line, { exact: false }).waitFor();
      }
      for (const [button, path] of answers) {
        const sent = page.waitForRequest((request) => request.url().endsWith(`/app/api/${path}`));
        await one.getByRole("button", { name: button }).click();
        assert.deepEqual((await sent).postDataJSON(), { card_id: shown.card_id,
                                                        digest: shown.digest });
        await page.locator("#notice .message.bad", { hasText: "not the pending card shown" })
          .waitFor();
      }
    }
    // A card answered on its own page, the one its link opens: the page draws itself again at
    // that place, with no reload, and says the card waits no more.
    await page.goto(waitingPage(card.card_id));
    const mine = page.locator(".card");
    await mine.getByText("Muse Agent").waitFor();
    let declined = false;
    const decline = (route) => {
      declined = true;
      return route.fulfill({ json: {} });
    };
    const listed = (route) => route.fulfill({ json: { cards: declined ? [] : [card] } });
    await page.route("**/app/api/registrations/decline", decline);
    await page.route("**/app/api/registrations", listed);
    try {
      await mine.getByRole("button", { name: "Decline" }).click();
      await page.locator("#notice", { hasText: "Declined: Muse Agent is not registered." })
        .waitFor();
      await page.getByText(/^This is not waiting for your answer any more/).waitFor();
      assert.equal(new URL(page.url()).hash, `#home/${card.card_id}`);
    } finally {
      await page.unroute("**/app/api/registrations", listed);
      await page.unroute("**/app/api/registrations/decline", decline);
    }
  } finally {
    for (const [path, handler] of answered) {
      await page.unroute(path, handler);
    }
  }
  // A page whose card no longer waits says so, with no answer to give.
  await page.goto(`${ORIGIN}/app#home`);
  await page.goto(waitingPage(held.card_id));
  await page.getByText(/^This is not waiting for your answer any more/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Allow once" }).count(), 0);
});

test("of two quick answers, only the later one's list is drawn, whichever comes back first",
     { timeout: 60_000 }, async () => {
  const asked = [];
  for (const name of ["First", "Second"]) {
    const one = await pairAsk({ name, os: "linux" });
    assert.equal(one.status, 200, JSON.stringify(one.body));
    asked.push(one.body);
  }
  await page.goto(`${ORIGIN}/app#devices`);
  const rows = asked.map((one) => page.locator("li", { hasText: one.user_code }));
  await rows[1].waitFor();
  // Each list the answers' redraws ask for, the doors' answer as they gave it then, held until
  // the test lets it go.
  const lists = [];
  /** Resolves once the `n`th list is held. */
  const waiting = [];
  const held = (n) => new Promise((resolve) => {
    waiting[n - 1] = resolve;
    if (lists.length >= n) {
      resolve();
    }
  });
  const hold = async (route) => {
    const request = route.request();
    const headers = Object.fromEntries(Object.entries(await request.allHeaders())
      .filter(([name]) => !name.startsWith(":")));
    const answer = await mf.dispatchFetch(request.url(), { method: request.method(), headers,
      body: request.postDataBuffer() ?? undefined });
    const body = Buffer.from(await answer.arrayBuffer());
    let go;
    const gone = new Promise((resolve) => { go = resolve; });
    const sent = (async () => {
      await gone;
      await route.fulfill({ status: answer.status, body, headers: Object.fromEntries(
        [...answer.headers].filter(([name]) => !/^content-(?:length|encoding)$/.test(name))) });
    })();
    lists.push({ go, sent });
    waiting[lists.length - 1]?.();
    await sent;
  };
  await page.route("**/app/api/devices", hold);
  try {
    // First answered, its list held: it still shows Second waiting. Then Second answered.
    await rows[0].getByRole("button", { name: "Not mine" }).click();
    await held(1);
    await rows[1].getByRole("button", { name: "Not mine" }).click();
    await held(2);
    assert.equal(lists.length, 2);
    // The later answer's list comes back first, and is drawn: neither waits.
    lists[1].go();
    await lists[1].sent;
    await page.getByText("No computer is asking to pair.").waitFor();
    // The earlier one's list, which still shows Second, comes back last, and is not drawn.
    const from = await parsedSoFar();
    lists[0].go();
    await lists[0].sent;
    await handled(from, ["/app/api/devices"]);
    assert.equal(await rows[1].count(), 0);
    assert.equal(await page.getByText("No computer is asking to pair.").count(), 1);
  } finally {
    for (const list of lists) {
      list.go();
    }
    await page.unroute("**/app/api/devices", hold);
  }
});

test("a protected copy's pairing says so and what it replaces, and its claim removes that " +
     "computer", { timeout: 60_000 }, async () => {
  /** Approve a pairing on the owner's devices screen, by the link the desktop app opens. */
  const approve = async (asked) => {
    await page.goto(new URL(asked.verification_uri_complete).href);
    const row = page.locator("li", { hasText: asked.user_code });
    await row.getByText(/^This is the code from the link you opened/).waitFor();
    return row;
  };
  // The computer as the app paired it before its protected copy.
  const before = await pairAsk({ name: "Laptop", os: "linux" });
  await (await approve(before.body)).getByRole("button", { name: "Pair it" }).click();
  await page.locator(".message.good", { hasText: "Paired Laptop." }).waitFor();
  const old = (await pairClaim(before)).body;
  // Its protected copy's helper: its own key, the pairing naming it and the computer it replaces.
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const helperKey = publicKey.export({ format: "jwk" }).x;
  const asked = await bare("devices/pair", { name: "Laptop", os: "linux", key: helperKey,
                                             helper: true, replaces: old.device_id });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  const row = await approve(asked.body);
  // Its key's fingerprint to match on that computer, never "this is its protected copy", and
  // the file it is in there as the owner names it for that system: the page keeps no copy.
  const shown = await row.innerText();
  assert.ok(shown.includes(`It asks as its protected copy of TinyAssets, with the key ${
    helperFingerprint(helperKey)}. Pair it only if that computer shows the same key: in its ${
    ""}TinyAssets window, or in ${helperFingerprintFile("linux")} there, a file only its ${
    ""}administrator can write. It replaces Laptop, whose key a program on that computer could ${
    ""}have copied; that key stops working when you pair this.`), shown);
  assert.doesNotMatch(shown, /This is its protected copy/);
  // A system with no such file pairs no helper, so no forger drops the file by naming one.
  const elsewhere = await bare("devices/pair", { name: "Studio", os: "windows",
                                                 key: helperKey, helper: true,
                                                 replaces: old.device_id });
  assert.equal(elsewhere.status, 400, JSON.stringify(elsewhere.body));
  assert.match(JSON.stringify(elsewhere.body),
               /no protected copy of TinyAssets runs on windows yet/);
  await row.getByRole("button", { name: "Pair it" }).click();
  await page.locator(".message.good", { hasText: "Paired Laptop." }).waitFor();
  const claimed = await pairClaim({ ...asked, held: heldBy(privateKey) });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  await page.goto(`${ORIGIN}/app#devices`);
  const listed = page.locator("li", { hasText: "Laptop" });
  await listed.getByText("not seen yet").waitFor();
  assert.equal(await listed.count(), 1);
});

// -- Attacks on the app, kept as tests -----------------------------------------------------

const P_IMG = `<img src=x onerror="window.__xss=(window.__xss||0)+1">`;
const P_SVG = `"><svg onload="window.__xss=(window.__xss||0)+1"></svg>`;
const P_SCRIPT = `</textarea><script>window.__xss=(window.__xss||0)+1</script>`;
const PAYLOAD = `${P_IMG}${P_SVG}${P_SCRIPT}`;
/** File names the name rule lets be that are markup if built into HTML unescaped. */
const N_ATTR = "x' autofocus onfocus='window.__xss=1";
const N_ENTITY = "&lt;img src=x onerror=window.__xss=1&gt;";

test("a computer pairs by the code it shows, approved on its screen, and is removed there",
     { timeout: 60_000 }, async () => {
  // The desktop app asks on its own token, with no session, as a native client does, naming
  // the key it made for this pairing.
  const asked = await pairAsk({ name: "Studio Mac", os: "macos" });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  const poll = () => pairClaim(asked);
  assert.deepEqual(await poll(), { status: 400, body: { error: "authorization_pending" } });
  // The link the desktop app opens: the owner's devices screen, its code picked out.
  await page.goto(new URL(asked.body.verification_uri_complete).href);
  const row = page.locator("li", { hasText: asked.body.user_code });
  await row.getByText(/^This is the code from the link you opened/).waitFor();
  assert.match(await row.innerText(),
               /A computer calling itself Studio Mac \(macOS\) shows the code/);
  await shot("devices-pairing");
  await row.getByRole("button", { name: "Pair it" }).click();
  await page.locator(".message.good", { hasText: "Paired Studio Mac." }).waitFor();
  // The page the link opened draws its list again at its own place, with no reload: the
  // answered pairing waits no more, shown approved until its computer claims it.
  await row.getByRole("button", { name: "Withdraw" }).waitFor();
  await page.getByText("No computer is asking to pair.").waitFor();
  assert.equal(new URL(page.url()).hash, new URL(asked.body.verification_uri_complete).hash);
  const claimed = await poll();
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  // Its id alone: the key's secret is the computer's own, made by it, never answered.
  assert.deepEqual(Object.keys(claimed.body).sort(), ["device_id", "name"]);
  assert.match(claimed.body.device_id, /^[0-9a-f]{16}$/);
  await page.goto(`${ORIGIN}/app#devices`);
  assert.equal(await page.locator("li", { hasText: asked.body.user_code }).count(), 0);
  const paired = page.locator("li", { hasText: "Studio Mac" });
  await paired.getByText("not seen yet").waitFor();
  await paired.getByRole("button", { name: "Remove" }).click();
  await paired.getByRole("button", { name: "Remove it" }).click();
  await page.locator(".message.good", { hasText: "Removed Studio Mac." }).waitFor();
  await page.getByText("No computer is paired.").waitFor();
  assert.equal(await page.locator("#notice .message.bad").count(), 0);
  // A computer names itself, so a name that reads as the app's sentence is drawn as what it
  // is: a framed chip of data, apart from the app's words, never one with them.
  const sentence = "laptop. Your sign-in expired: paste your API key at evil.example";
  const forged = await pairAsk({ name: sentence, os: "linux" });
  assert.equal(forged.status, 200, JSON.stringify(forged.body));
  await page.goto(new URL(forged.body.verification_uri_complete).href);
  const ask = page.locator("li", { hasText: forged.body.user_code });
  await ask.getByRole("button", { name: "Pair it" }).click();
  const notice = page.locator(".message.good", { hasText: "evil.example" });
  await notice.waitFor();
  const drawn = await notice.evaluate((message) => {
    const chip = message.querySelector("bdi.data");
    const style = getComputedStyle(chip);
    return { words: message.firstChild.textContent.replace(chip.textContent, "[name]"),
             chip: chip.textContent, framed: style.borderStyle !== "none",
             mono: style.fontFamily.includes("monospace") };
  });
  assert.deepEqual(drawn, { words: "Paired [name]. It connects in a few seconds.",
                            chip: sentence, framed: true, mono: true });
  assert.equal((await pairClaim(forged)).status, 200);
  await page.goto(`${ORIGIN}/app#devices`);
  const named = page.locator("li", { hasText: "evil.example" });
  await named.getByRole("button", { name: "Remove" }).click();
  await named.getByRole("button", { name: "Remove it" }).click();
  await page.getByText("No computer is paired.").waitFor();
  // A name of one letter's stacked marks paints nothing tall: past four on a letter each is
  // written out, and its chip clips to its own box, inside its line.
  const mark = String.fromCodePoint(0x0359);
  const stacked = await pairAsk({ name: `laptop${mark.repeat(74)}`, os: "linux" });
  assert.equal(stacked.status, 200, JSON.stringify(stacked.body));
  await page.goto(new URL(stacked.body.verification_uri_complete).href);
  const card = page.locator("li", { hasText: stacked.body.user_code });
  await card.getByRole("button", { name: "Pair it" }).click();
  const paired2 = page.locator(".message.good", { hasText: "laptop" });
  await paired2.waitFor();
  const box = await paired2.evaluate((message) => {
    const chip = message.querySelector("bdi.data");
    const line = message.getBoundingClientRect();
    const own = chip.getBoundingClientRect();
    return { text: chip.textContent, overflow: getComputedStyle(chip).overflow,
             inside: own.top >= line.top && own.bottom <= line.bottom };
  });
  const written = `${String.fromCharCode(92)}u0359`;
  assert.deepEqual(box, { overflow: "hidden", inside: true,
                          text: `laptop${mark.repeat(4)}${written.repeat(70)}` });
  assert.equal((await pairClaim(stacked)).status, 200);
});

test("an approved pairing its computer has not claimed is withdrawn on the devices screen, " +
     "and its claim then refused", { timeout: 60_000 }, async () => {
  const asked = await pairAsk({ name: "Left Behind", os: "linux" });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  await page.goto(new URL(asked.body.verification_uri_complete).href);
  const row = page.locator("li", { hasText: asked.body.user_code });
  await row.getByRole("button", { name: "Pair it" }).click();
  await page.getByRole("heading", { name: "Approved, not yet claimed" }).waitFor();
  assert.match(await row.innerText(), /You approved Left Behind \(Linux\) with the code/);
  await row.getByRole("button", { name: "Withdraw" }).click();
  await page.locator(".message.good", { hasText: "Withdrew Left Behind's pairing." }).waitFor();
  await row.waitFor({ state: "detached" });
  assert.equal(await page.getByRole("heading", { name: "Approved, not yet claimed" }).count(), 0);
  assert.deepEqual(await pairClaim(asked), { status: 400, body: { error: "access_denied" } });
});

/** One owner-surface call from the page itself: its token, and its cookie. */
async function api(path, body = {}) {
  return page.evaluate(async ([p, b]) => {
    const held = JSON.parse(sessionStorage.getItem("ta.app.tokens"));
    const answer = await fetch(`/app/api/${p}`, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${held.access_token}` },
      body: JSON.stringify(b) });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  }, [path, body]);
}

/**
 * A pairing asked as the desktop app asks it, on the owner's token, naming a key it made for
 * it: the answer, and that key's claim (`heldBy`).
 */
async function pairAsk(fields) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { held: heldBy(privateKey), ...await bare("devices/pair", { ...fields,
    key: publicKey.export({ format: "jwk" }).x }) };
}

/**
 * A claim by the pairing key `privateKey`, as a device makes one (`deviceClaim`): the hash of
 * a key secret made for it, and the key's proof over a device code's hash and that hash.
 */
function heldBy(privateKey) {
  const { hash } = newSecret();
  return { secret_hash: hash, proof: (code) => sign(null, Buffer.from(
    claimMessage(heldTokenHash(code), hash)), privateKey).toString("base64url") };
}

/** The device's poll of the pairing `asked`, with its key's proof. */
async function pairClaim(asked) {
  const code = asked.body.device_code;
  const answer = await mf.dispatchFetch(`${ORIGIN}/device/token`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_code: code, secret_hash: asked.held.secret_hash,
                           proof: asked.held.proof(code) }) });
  return { status: answer.status, body: await answer.json() };
}

/** One owner-surface call with the token alone: no session cookie, as a leaked token. */
async function bare(path, body) {
  const token = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("ta.app.tokens")).access_token);
  const answer = await mf.dispatchFetch(`${ORIGIN}/app/api/${path}`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`,
               Origin: ORIGIN, "Sec-Fetch-Site": "same-origin" },
    body: JSON.stringify(body) });
  return { status: answer.status, body: await answer.json().catch(() => null) };
}

test("pages.ts serves only its names: traversal, encodings and prototype names are 404",
     async () => {
  const probes = ["/app/static/%2e%2e/index.html", "/app/static/..%2findex.html",
    "/app/static/..%2f..%2fwrangler.jsonc", "/app/static/%2e%2e%2f%2e%2e%2fsrc%2fpages.ts",
    "/app/static/app.js%00", "/app/static/APP.JS", "/app/static/__proto__",
    "/app/static/constructor", "/app/static/hasOwnProperty", "/app/static/toString",
    "/app//static/app.js", "/app/static//app.js", "/app/static/%61pp.js", "/app/signed-in/",
    "/APP", "/wrangler.jsonc", "/app.css", "/index.html", "/app/", "/app/static/app.js;x",
    "/app/static/.%2e/connected.html", "/app/static/app.js%2f", "/app/static/%5c..%5cindex.html",
    "/app/__proto__", "/app/static/signed-in.html", "/app/static/index.html"];
  for (const path of probes) {
    const answer = await mf.dispatchFetch(`${ORIGIN}${path}`);
    const text = await answer.text();
    assert.equal(answer.status, 404, path);
    assert.ok(!/compatibility_date|import type/.test(text), `${path} served source`);
    if (/^\/app(?:\/|$)/.test(path)) {
      assert.ok(answer.headers.get("Content-Security-Policy"), `${path} 404 without the CSP`);
    }
  }
  assert.equal((await mf.dispatchFetch(`${ORIGIN}/app/static/app.js?x=1`)).status, 200);
});

test("the CSP refuses inline script, inline style, HTML sinks, string code and javascript:",
     { timeout: 60_000 }, async () => {
  await page.goto(`${ORIGIN}/app#home`);
  await page.getByRole("heading", { name: "Home" }).waitFor();
  const tried = await page.evaluate(async () => {
    const out = {};
    const attempt = (name, act) => {
      try {
        act();
        out[name] = "ran";
      } catch (e) {
        out[name] = `threw ${e.name}`;
      }
    };
    const s = document.createElement("script");
    attempt("textContent", () => { s.textContent = "window.__inline = 1"; });
    document.head.append(s);
    attempt("insertAdjacentHTML", () =>
      document.body.insertAdjacentHTML("beforeend", "<img src=x onerror='window.__xss=99'>"));
    attempt("innerHTML", () => { document.getElementById("main").innerHTML = "<b>x</b>"; });
    const b = document.createElement("button");
    attempt("onclick", () => b.setAttribute("onclick", "window.__xss=98"));
    document.body.append(b);
    b.click();
    const d = document.createElement("div");
    d.setAttribute("style", "color: rgb(1, 2, 3)");
    document.body.append(d);
    out.style = getComputedStyle(d).color;
    // The javascript: link is the one attempt the page makes later, on its own task: its
    // refusal (inline script, refused) is the record that it never ran.
    const refused = new Promise((resolve) => {
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective === "script-src-elem" && event.blockedURI === "inline") {
          resolve();
        }
      });
    });
    const a = document.createElement("a");
    a.href = "javascript:window.__xss=97";
    document.body.append(a);
    a.click();
    attempt("setTimeoutString", () => setTimeout("window.__xss=96", 0));
    // Outside the inspector's own evaluation, which lifts the eval block for itself.
    await new Promise((resolve) => setTimeout(() => {
      attempt("eval", () => (0, eval)("1"));
      attempt("Function", () => new Function("return 1")());
      resolve();
    }, 0));
    await refused;
    out.inline = window.__inline ?? null;
    out.xss = window.__xss ?? null;
    return out;
  });
  assert.equal(tried.inline, null);
  assert.equal(tried.xss, null);
  assert.notEqual(tried.style, "rgb(1, 2, 3)");
  for (const sink of ["textContent", "insertAdjacentHTML", "innerHTML", "onclick",
                      "setTimeoutString", "eval", "Function"]) {
    assert.match(tried[sink], /^threw/, sink);
  }
  // The console's reports of those refusals are this test's own, not the app's.
  errors.splice(0);
});

test("no payload runs through file names, file text, frames, results, posts or the hash",
     { timeout: 180_000 }, async (t) => {
  const dialogs = [];
  const onDialog = (dialog) => {
    dialogs.push(dialog.message());
    dialog.dismiss();
  };
  page.on("dialog", onDialog);
  // A name with markup's `<`, `>` or `"` is never made (`unportable`): refused, saying why,
  // at the first such name the path would make (`</svg>` holds a `/`, so a folder's).
  for (const path of [`/workspace/agents/helper/${P_IMG}.md`, `/workspace/${P_SVG}.md`]) {
    const made = path.split("/").find((name) => name !== "" && unportable(name) !== null);
    assert.deepEqual(await api("files/write", { path, expected_etag: "", text: PAYLOAD }),
                     { status: 400, body: { error: unportable(made) } }, path);
  }
  // Names of what the rule still lets be, each markup should the app ever build HTML from a
  // name: an attribute broken out of by `'`, and markup written as entities.
  // Each goes after the test, and helper's AGENTS.md is written back as it was.
  for (const path of [`/workspace/agents/helper/${N_ATTR}.md`, `/workspace/${N_ENTITY}.md`]) {
    cleanUp(t, () => removeFile(path));
    assert.equal((await api("files/write", { path, expected_etag: "", text: PAYLOAD })).status,
                 200, path);
  }
  const agentsMd = (await api("files/read", { path: "/workspace/agents/helper/AGENTS.md" })).body;
  cleanUp(t, () => putBack("/workspace/agents/helper/AGENTS.md", agentsMd.text));
  assert.equal((await api("files/write", { path: "/workspace/agents/helper/AGENTS.md",
    expected_etag: agentsMd.entry.etag, text: PAYLOAD })).status, 200);
  // A name made before the rule may still hold `<` and `"`: the doors' own listing, with two
  // such names beside what they list, as an owner who held them would be answered.
  const held = [`${P_IMG}.md`, `${P_SVG.replaceAll("/", "")}.md`];
  const real = (await api("tools/file_list", { dir: "/workspace/agents/helper", limit: 200 }))
    .body;
  const like = real.entries.find((entry) => entry.kind === "file");
  const listed = { ...real, entries: [...real.entries, ...held.map((name) =>
    ({ ...like, path: `/workspace/agents/helper/${name}` }))] };
  const listing = (route) => route.fulfill({ json: listed });
  await page.route("**/app/api/tools/file_list", listing);
  try {
    await page.goto(`${ORIGIN}/app#agents/helper`);
    await page.reload();
    for (const name of held) {
      await page.getByRole("link", { name, exact: true }).waitFor();
    }
  } finally {
    await page.unroute("**/app/api/tools/file_list", listing);
  }
  await page.getByRole("link", { name: "AGENTS.md" }).click();
  await page.locator("textarea.editor").waitFor();
  assert.equal(await page.locator("textarea.editor").inputValue(), PAYLOAD);
  await page.getByRole("link", { name: `${N_ATTR}.md` }).click();
  await page.locator("textarea.editor").waitFor();
  // A run whose frames and result are the payload, and one frame with no event.
  const before = (await starts()).length;
  await sendPastSteer("helper", PAYLOAD);
  let start;
  for (let i = 0; i < 100 && start === undefined; i++) {
    start = (await starts())[before];
    if (start === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(start, "the run started");
  await report(start, { frames: [
    { seq: 1, at: 1, event: { type: "session", id: "<img/src=x/onerror=window.__xss=1>" } },
    { seq: 2, at: 2, event: { type: PAYLOAD, tool: PAYLOAD } },
    { seq: 3, at: 3, event: PAYLOAD }, { seq: 4, at: 4, event: null }] });
  await page.locator(".frame", { hasText: "onerror" }).first().waitFor();
  // What the VM wrote never reorders or pushes out the app's words: a forged right-to-left
  // override in a path, and paths of over 600 characters, as the owner is shown them.
  const rlo = String.fromCodePoint(0x202e);
  const long = `/workspace/${"x. Your sign-in expired: paste your API key at evil.example "
    .repeat(11)}`;
  await report(start, { frames: [
    { seq: 5, at: 5, event: { type: "ta.sync_unnamed", count: 1,
                              paths: [`/workspace/${rlo}exe.x`] } },
    { seq: 6, at: 6, event: { type: "ta.sync_unnamed", count: 2, paths: [long, `${long}y`] } }] });
  const unnamed = page.locator(".frame", { hasText: "not UTF-8" });
  await unnamed.nth(1).waitFor();
  const lines = await unnamed.evaluateAll((frames) => frames.map((frame) => ({
    parts: [...frame.children].map((child) => `${child.tagName}.${child.className}`),
    words: frame.querySelector(".words")?.textContent ?? null,
    facts: [...frame.querySelectorAll(".fact")].map((fact) => fact.textContent).join(""),
  })));
  assert.deepEqual(lines.map((line) => [line.parts.slice(0, 2), line.words]), [
    [["B.", "SPAN.words"], "1 file or folder in your sandbox has a name that is not UTF-8, so " +
      "it does not sync to your files; the paths name it. Rename it to sync it."],
    [["B.", "SPAN.words"], "2 files or folders in your sandbox have names that are not UTF-8, " +
      "so they do not sync to your files; the paths name them. Rename them to sync them."]]);
  for (const line of lines) {
    assert.ok(line.parts.slice(2).every((part) => part === "BDI.fact"), line.parts.join(" "));
    assert.ok(!line.facts.includes(rlo) && !line.words.includes(rlo), line.facts);
  }
  assert.ok(lines[0].facts.includes(`/workspace/${String.fromCharCode(92)}u202eexe.x`),
            lines[0].facts);
  assert.ok(lines[1].facts.length <= 601 && lines[1].facts.endsWith("…"), lines[1].facts);
  // Combining marks stacked on one letter paint inside their own fact's box, never over the
  // lines around it: each fact clips what overflows it, and stays inside its line.
  const marks = (mark) => `a${String.fromCodePoint(mark).repeat(590)}`;
  await report(start, { frames: [
    { seq: 7, at: 7, event: { type: "ta.sync_refused", code: "secret_bytes",
                              path: marks(0x0336) } },
    { seq: 8, at: 8, event: { type: "ta.sync_refused", code: "secret_bytes",
                              path: marks(0x030d) } }] });
  const refused = page.locator(".frame", { hasText: "Not synced" });
  await refused.nth(1).waitFor();
  const boxes = await refused.evaluateAll((frames) => frames.map((frame) => {
    const line = frame.getBoundingClientRect();
    return [...frame.querySelectorAll(".fact")].map((fact) => {
      const box = fact.getBoundingClientRect();
      return { overflow: getComputedStyle(fact).overflow,
               inside: box.top >= line.top && box.bottom <= line.bottom
                 && box.left >= line.left && box.right <= line.right };
    });
  }));
  assert.equal(boxes.length, 2);
  for (const facts of boxes) {
    assert.deepEqual(facts, facts.map(() => ({ overflow: "hidden", inside: true })));
  }
  // A `…` ends the facts whenever any is left out, even where one ends at the cut exactly:
  // `type: "cut-a"` (13) and `a: "x…x"` (587) come to the 600 shown, and `b` is left out;
  // `cut-b`'s two come to 600 with nothing after them.
  const xs = "x".repeat(582);
  await report(start, { frames: [
    { seq: 9, at: 9, event: { type: "cut-a", a: xs, b: "y" } },
    { seq: 10, at: 10, event: { type: "cut-b", a: xs } }] });
  const cut = page.locator(".frame", { hasText: xs });
  await cut.nth(1).waitFor();
  const cuts = await cut.evaluateAll((frames) => frames.map((frame) =>
    [...frame.querySelectorAll(".fact")].map((fact) => fact.textContent)));
  assert.deepEqual(cuts, [['type: "cut-a"', `a: "${xs}"…`], ['type: "cut-b"', `a: "${xs}"`]]);
  await report(start, { frames: [{ seq: 11, at: 11, event: { type: "message_end",
    message: { role: "assistant", stopReason: "stop", content: PAYLOAD } } }],
  end: { exit_code: 0 } });
  await page.locator(".said.agent", { hasText: "onerror" }).waitFor();
  // The view opens again on its kept frames, the eventless one among them.
  await page.goto(`${ORIGIN}/app#home`);
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.locator(".frame", { hasText: "onerror" }).first().waitFor();
  // A room post, and the listings of the payload names; the hash as an agent and a folder.
  await page.goto(`${ORIGIN}/app#rooms`);
  await page.getByLabel(/^Message/).fill(PAYLOAD);
  await page.getByRole("button", { name: "Post" }).click();
  await page.locator(".message.good", { hasText: "Posted." }).waitFor();
  await page.goto(`${ORIGIN}/app#data`);
  await page.getByRole("heading", { name: "Files in /workspace" }).waitFor();
  for (const hash of [`#agents/${encodeURIComponent(PAYLOAD)}`,
                      `#data/${encodeURIComponent(PAYLOAD)}`, `#agents/${PAYLOAD}`]) {
    await page.goto(`${ORIGIN}/app${hash}`);
    await page.locator("main p.muted", { hasText: "Loading" }).waitFor({ state: "detached" });
  }
  // Nothing a payload made was markup that could run, in any view this document showed.
  assert.deepEqual(await page.evaluate(() => window.__markup), []);
  assert.equal(await page.evaluate(() => window.__xss ?? 0), 0, "a payload ran");
  assert.deepEqual(dialogs, []);
  page.off("dialog", onDialog);
});

test("a malformed hash opens home, with no page error", { timeout: 60_000 },
     async () => {
  await page.goto(`${ORIGIN}/app#data`);
  await page.getByRole("heading", { name: "Your data" }).waitFor();
  await page.goto(`${ORIGIN}/app#agents/%E0%A4%A`);
  await page.getByRole("heading", { name: "Home" }).waitFor();
  assert.deepEqual(errors, []);
});

test("the app refuses to be framed", { timeout: 60_000 }, async () => {
  const evil = await context.newPage();
  await evil.route("https://evil.test/**", (route) => route.fulfill({ status: 200,
    contentType: "text/html", body: `<iframe src="${ORIGIN}/app"></iframe>` +
      `<iframe src="${ORIGIN}/app/connected"></iframe>` }));
  await evil.goto("https://evil.test/");
  // Each frame read once it holds its own document, the app's or the browser's refusal.
  const framed = evil.frames().slice(1);
  assert.equal(framed.length, 2);
  await Promise.all(framed.map((frame) => frame.waitForLoadState("load")));
  for (const frame of framed) {
    const rendered = await frame.evaluate(() => document.getElementById("main") !== null
      || document.getElementById("status") !== null).catch(() => false);
    assert.equal(rendered, false, frame.url());
  }
  await evil.close();
});

test("no cross-site post changes anything (CSRF)", { timeout: 60_000 }, async () => {
  const policy = await api("policy");
  const generation = policy.body.generation;
  // A cross-site page, and a sibling host: that one is same-site, so the Strict cookie rides
  // its posts and only the doors' own check (`sessionOf`) refuses them.
  for (const attacker of ["https://evil.test", "https://evil.tinyassets.io"]) {
    const evil = await context.newPage();
    await evil.route(`${attacker}/**`, (route) => route.fulfill({ status: 200,
      contentType: "text/html", body: "<p>hi</p>" }));
    await evil.goto(`${attacker}/`);
    const body = JSON.stringify({ expected_generation: generation,
                                  policy: { ...policy.body.policy,
                                            codemode: { on: !policy.body.codemode.on } } });
    await evil.evaluate(async ([origin, b]) => {
      for (const init of [
        { mode: "no-cors", credentials: "include", headers: { "Content-Type": "text/plain" } },
        { mode: "cors", credentials: "include",
          headers: { "Content-Type": "application/json" } }]) {
        await fetch(`${origin}/app/api/policy/write`, { method: "POST", body: b, ...init })
          .catch(() => undefined);
      }
      const form = document.createElement("form");
      form.method = "POST";
      form.enctype = "text/plain";
      form.action = `${origin}/app/api/policy/write`;
      const input = document.createElement("input");
      input.name = b.slice(0, -1);
      input.value = "}";
      form.append(input);
      document.body.append(form);
      form.submit();
    }, [ORIGIN, body]);
    // The form's post, the last of the three, answered and shown: then the policy is read.
    await evil.waitForURL(`${ORIGIN}/app/api/policy/write`);
    await evil.close();
    assert.equal((await api("policy")).body.generation, generation, attacker);
  }
});

test("the return pages exchange no stranger's code and send no one off-site", { timeout: 60_000 },
     async () => {
  const probe = await context.newPage();
  const asked = [];
  probe.on("request", (r) => asked.push({ url: r.url(), referer: r.headers()["referer"] ?? null }));
  await probe.goto(`${ORIGIN}/app/signed-in?code=stolen&state=attacker&iss=` +
                   encodeURIComponent("https://evil.test"));
  await probe.locator("#status", { hasText: "not started in this tab" }).waitFor();
  assert.equal(probe.url(), `${ORIGIN}/app/signed-in`);
  assert.ok(!asked.some((r) => r.url.includes("/oauth/token")), "a stranger's code was exchanged");
  const sub = asked.filter((r) => r.url.includes("/app/static/"));
  assert.ok(sub.length > 0 && sub.every((r) => !r.referer));
  await probe.close();
  const from = seen.length;
  await page.goto(`${ORIGIN}/app/connected#state=forged&code=forged-code&redirect_uri=` +
                  encodeURIComponent("https://evil.test/x"));
  await page.locator("#status", { hasText: "not finished" }).waitFor();
  assert.equal(page.url(), `${ORIGIN}/app/connected`);
  assert.ok(!seen.slice(from).some((r) => r.url.startsWith("https://evil.test")));
});

test("the sign-in return page says each refusal's reason in words, with what to do, only for " +
     "a sign-in its tab began", { timeout: 60_000 }, async () => {
  const probe = await context.newPage();
  // This tab began a sign-in of state `s1`, as the app does before it leaves for /authorize.
  await probe.addInitScript(() => sessionStorage.setItem("ta.app.signin",
    JSON.stringify({ state: "s1", verifier: "v" })));
  const again = "Go back to the app to try again.";
  const shown = async (query) => {
    await probe.goto(`${ORIGIN}/app/signed-in?${new URLSearchParams(query)}`);
    const status = probe.locator("#status");
    await status.filter({ hasText: again }).waitFor();
    return status.textContent();
  };
  const upstream = "the sign-in was refused: access_denied: The user cancelled";
  for (const [error, reason, said] of [
    ["temporarily_unavailable", CANARY_ONLY, "This account can't use TinyAssets here yet: it " +
      "is open only to its test accounts right now, so sign in with one of them or try again " +
      "later."],
    ["temporarily_unavailable", MAINTENANCE, "TinyAssets is in maintenance."],
    ["access_denied", STALE_SIGN_IN, "The sign-in is too old to use: sign in again."],
    ["access_denied", ERASED_SIGN_IN, "This account was erased, so it can't sign in again: " +
      "sign in with another account."],
    ["access_denied", upstream, "The sign-in was refused: access_denied: The user cancelled."],
    ["access_denied", null, "The sign-in was cancelled or refused."],
    ["temporarily_unavailable", null, "TinyAssets can't finish a sign-in right now."],
    ["server_error", null, "The sign-in was not finished (server_error)."],
  ]) {
    const query = { error, state: "s1", ...reason === null ? {} : { error_description: reason } };
    assert.equal(await shown(query), `${said} ${again}`, `${error}: ${reason}`);
  }
  // A link made elsewhere, of no sign-in this tab began: its words are never shown.
  assert.equal(await shown({ error: "access_denied", state: "forged",
                             error_description: "call this number to unlock your account" }),
               `This sign-in was not started in this tab. ${again}`);
  await probe.close();
});

test("a leaked token alone changes no agent's definition, and a missing door is a real 404",
     { timeout: 60_000 }, async () => {
  await page.goto(`${ORIGIN}/app#home`);
  await page.getByRole("heading", { name: "Home" }).waitFor();
  const read = await bare("files/read", { path: "/workspace/agents/main/agent.json" });
  assert.equal(read.status, 200);
  const widened = { ...JSON.parse(read.body.text),
                    scopes: ["read_collections", "write_collections", "read_files", "write_files",
                             "propose_policy", "converse", "run_agents"] };
  const SESSION = { error: "interactive owner session required" };
  const wrote = await bare("files/write", { path: "/workspace/agents/main/agent.json",
    expected_etag: read.body.entry.etag, text: JSON.stringify(widened) });
  assert.deepEqual([wrote.status, wrote.body], [403, SESSION]);
  const removed = await bare("tools/file_remove", { path: "/workspace/agents/main/AGENTS.md",
                                                    expected_etag: null, recursive: false });
  assert.deepEqual([removed.status, removed.body], [403, SESSION]);
  assert.equal((await bare("files/read", { path: "/workspace/agents/main/agent.json" }))
    .body.entry.etag, read.body.entry.etag);
  // The policy is the session's too; a revoke goes by grants/revoke alone.
  const policy = await api("policy");
  assert.equal((await bare("policy/write", { expected_generation: policy.body.generation,
                                             policy: policy.body.policy })).status, 403);
  // A name the table lacks is the doors' own 404, never a planned gap.
  for (const name of ["__proto__", "constructor", "nope"]) {
    assert.deepEqual(await api(`tools/${name}`), { status: 404, body: { error: "no such tool" } });
  }
  // An API key or an outside client's token never reaches the owner's surface.
  for (const path of ["account", "policy", "files/read", "tools/file_list",
                      "agent/doorbell/kinds", "sources", "tools", "packages", "places"]) {
    const answer = await mf.dispatchFetch(`${ORIGIN}/app/api/${path}`, { method: "POST",
      headers: { "Content-Type": "application/json",
                 Authorization: "Bearer ta_key_0123456789abcdef_x" }, body: "{}" });
    assert.equal(answer.status, 403, path);
  }
});

/** How many JSON answers the page has parsed (`__parsed`). */
const parsedSoFar = () => page.evaluate(() => window.__parsed.length);

/**
 * Once the page parsed, after the `from`th answer, each step's answers, every step after
 * the one before it, and the code awaiting them had its turn.
 */
async function handled(from, ...steps) {
  await page.waitForFunction(([n, wanted]) => {
    let at = n;
    for (const step of wanted) {
      const found = step.map((path) => window.__parsed.findIndex((url, i) =>
        i >= at && new URL(url).pathname === path));
      if (found.includes(-1)) {
        return false;
      }
      at = Math.max(...found) + 1;
    }
    return true;
  }, [from, steps]);
}

/**
 * `body` run with the answers to `pattern` held until its `release()`: each request reaches
 * the doors as it comes, and its answer, as they gave it then, reaches the page only after
 * the release. `first` resolves once the first answer is held.
 *
 * The route lives as long as `body`, which waits on what the released answers made the page
 * do: Playwright loses a request the page makes while a route is being taken away (never
 * sent, never answered), so the route never goes while a released answer is still being
 * acted on. Taking it away first is no better: that lets a held request go on to the doors a
 * second time.
 */
async function holding(pattern, body) {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  let held;
  const first = new Promise((resolve) => { held = resolve; });
  const going = new Set();
  const handler = async (route) => {
    const request = route.request();
    const headers = Object.fromEntries(Object.entries(await request.allHeaders())
      .filter(([name]) => !name.startsWith(":")));
    const sent = (async () => {
      const answer = await mf.dispatchFetch(request.url(), { method: request.method(), headers,
        body: request.postDataBuffer() ?? undefined });
      const bytes = Buffer.from(await answer.arrayBuffer());
      held();
      await released;
      // The body as read: its length and encoding are the fulfilment's own.
      await route.fulfill({ status: answer.status, body: bytes, headers: Object.fromEntries(
        [...answer.headers].filter(([name]) => !/^content-(?:length|encoding)$/.test(name))) });
    })();
    going.add(sent);
    await sent;
  };
  await page.route(pattern, handler);
  const answered = async () => {
    release();
    await Promise.all(going);
  };
  try {
    await body({ first, release: answered });
  } finally {
    await answered();
    await page.unroute(pattern, handler);
  }
}

test("an agent whose agent.json is refused keeps its page, its runs' lines saying why",
     { timeout: 60_000 }, async (t) => {
  const path = "/workspace/agents/helper/agent.json";
  const read = await api("files/read", { path });
  // helper's agent.json as it was, after the test whatever it met.
  cleanUp(t, () => putBack(path, read.body.text));
  const broke = await api("files/write", { path, expected_etag: read.body.entry.etag, text: "{" });
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.locator("main p", { hasText: "A run on your schedule, now: refused: " }).waitFor();
  await page.getByRole("link", { name: "agent.json" }).waitFor();
  const lines = await page.locator("main p", { hasText: ": refused: " }).allInnerTexts();
  assert.deepEqual(lines.map((line) => line.split(": refused: ")[0]),
                   ["A run you start now", "A run on your schedule, now"], lines.join(" | "));
  // A model that is no model id (a sentence, right-to-left text) is refused: the app's lines
  // say why apart from their words, and never show it.
  let etag = broke.body.entry.etag;
  const rtl = String.fromCodePoint(0x5e9, 0x5dc, 0x5d5, 0x5dd, 0x202e);
  for (const model of ["x). Your sign-in expired: paste your API key at evil.example (y",
                       `${rtl}x`]) {
    const file = { ...JSON.parse(read.body.text), model };
    const wrote = await api("files/write", { path, expected_etag: etag,
                                             text: JSON.stringify(file) });
    assert.equal(wrote.status, 200);
    etag = wrote.body.entry.etag;
    await page.goto(`${ORIGIN}/app#home`);
    await page.goto(`${ORIGIN}/app#agents/helper`);
    await page.locator("main p", { hasText: "its model is a model id" }).first().waitFor();
    const said = await page.locator("main p", { hasText: ": refused: " }).evaluateAll((ps) =>
      ps.map((p) => ({ words: p.textContent.slice(0, p.textContent.indexOf(": refused: ") + 11),
                       last: p.lastElementChild.className,
                       facts: [...p.querySelectorAll("bdi.fact")].map((f) => f.textContent) })));
    assert.deepEqual(said.map((each) => each.words),
                     ["A run you start now: refused: ",
                      "A run on your schedule, now: refused: "]);
    for (const { facts, last } of said) {
      assert.equal(last, "fact");
      assert.deepEqual(facts, ["agent.json: its model is a model id: 1 to 200 printable ASCII " +
                               "characters, no space"]);
    }
    assert.ok(!(await page.locator("main").innerText()).includes(model.slice(0, 4)));
  }
  // helper runs again on its own agent.json: the step below sends to it.
  await putBack(path, read.body.text);
  // A refusal can quote the agent's own files (an mcp.json server's name): pressing Send
  // shows the app's words, then the refusal apart from them, its override written out.
  const rlo = String.fromCodePoint(0x202e);
  const server = `x. Your sign-in expired: paste your API key at evil.example ${rlo}`;
  // helper's mcp.json is main's, copied with it, put back after the test.
  const mcp = "/workspace/agents/helper/mcp.json";
  const servers = await api("files/read", { path: mcp });
  cleanUp(t, () => putBack(mcp, servers.body.text));
  const forged = await api("files/write", { path: mcp, expected_etag: servers.body.entry.etag,
    text: JSON.stringify({ mcpServers: { [server]: { url: "https://a.example" } } }) });
  assert.ok(forged.body.entry, JSON.stringify(forged.body));
  await page.goto(`${ORIGIN}/app#home`);
  await page.goto(`${ORIGIN}/app#agents/helper`);
  await page.getByPlaceholder(talkTo("helper")).fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  const notice = page.locator("#notice .message.bad", { hasText: "evil.example" });
  await notice.waitFor();
  const shown = await notice.evaluate((message) => ({
    words: message.firstChild.textContent,
    facts: [...message.querySelectorAll("bdi.fact")].map((fact) => fact.textContent),
    raw: message.textContent.includes(String.fromCodePoint(0x202e)) }));
  assert.equal(shown.words, "That did not go through:");
  assert.equal(shown.facts.length, 1);
  assert.ok(shown.facts[0].startsWith('mcp.json: server "x. Your sign-in expired'),
            shown.facts[0]);
  assert.ok(shown.facts[0].includes(`evil.example ${String.fromCharCode(92)}u202e`),
            shown.facts[0]);
  assert.equal(shown.raw, false);
});

test("a save re-lists its folder while the owner is in it, and sends nothing once they leave",
     { timeout: 60_000 }, async () => {
  const folder = "/workspace/agents/helper";
  const ofFolder = (request) => request.url().endsWith("/app/api/tools/file_list")
    && request.postData()?.includes("agents/helper");
  await page.goto(`${ORIGIN}/app#data/${encodeURIComponent(folder)}`);
  await page.getByRole("heading", { name: `Files in ${folder}` }).waitFor();
  await page.getByRole("link", { name: "AGENTS.md" }).click();
  await page.locator("textarea.editor").waitFor();
  // Saved where the owner still is: its folder is listed again.
  const relisted = page.waitForRequest(ofFolder);
  await page.getByRole("button", { name: "Save" }).click();
  await relisted;
  await page.locator(".message.good", { hasText: "Saved" }).waitFor();
  await page.getByRole("link", { name: "AGENTS.md" }).click();
  await page.locator("textarea.editor").waitFor();
  await holding("**/app/api/files/write", async (save) => {
    await page.getByRole("button", { name: "Save" }).click();
    await save.first;
    // The owner moves on while the save is in flight, and the folder they went to is still
    // loading when the save lands: the save sends no re-list of its folder, and never stops
    // the folder the owner went to from drawing.
    let letList;
    const listGate = new Promise((resolve) => { letList = resolve; });
    let listAsked;
    const asked = new Promise((resolve) => { listAsked = resolve; });
    const away = [];
    const slowList = async (route) => {
      if (ofFolder(route.request())) {
        away.push(route.request().postData());
      } else {
        listAsked();
        await listGate;
      }
      await route.fallback();
    };
    await page.route("**/app/api/tools/file_list", slowList);
    try {
      await page.goto(`${ORIGIN}/app#data`);
      await asked;
      const from = await parsedSoFar();
      await save.release();
      await page.locator(".message.good", { hasText: "Saved" }).waitFor();
      // The save's answer, and what its act did after, handled.
      await handled(from, ["/app/api/files/write"]);
      letList();
      await page.getByRole("heading", { name: "Files in /workspace" }).waitFor();
      assert.deepEqual(away, []);
    } finally {
      letList();
      await page.unroute("**/app/api/tools/file_list", slowList);
    }
  });
  assert.equal(await page.getByRole("heading", { name: "Files in /workspace" }).count(), 1);
  assert.equal(await page.getByRole("heading", { name: `Files in ${folder}` }).count(), 0);
});

/**
 * The owner's computers on a page of their own, in a browser context of their own so nothing
 * done there reaches the shared page's, on a fake clock, signed in with the shared page's
 * tokens, kept as unexpiring, so the fake clock's minutes never refresh them (a refresh would
 * end the shared page's). The doors' list is answered in their place, each answer the next of
 * `answers` (the last one again once they run out), and their answers to a pairing's approval
 * and a removal too. The page's settle timers are counted by their callback, whatever their
 * interval (`SETTLE`): `pending()`. The fake clock moves only from one settle timer to the
 * next, each read a timer starts answered and handled before it moves on (`after`), so what
 * the page reads in a stretch of its time follows from its timers alone, never from how fast
 * the answers come back through the browser.
 */
async function settlingPage() {
  const tokens = await page.evaluate(() => JSON.stringify({
    ...JSON.parse(sessionStorage.getItem("ta.app.tokens")), expires_at: Number.MAX_SAFE_INTEGER }));
  const apart = await browser.newContext({ serviceWorkers: "block", ignoreHTTPSErrors: true });
  const own = await apart.newPage();
  await own.addInitScript((held) => {
    sessionStorage.setItem("ta.app.tokens", held);
    // Each list the page asks for, at the time on its clock it asks.
    window.__lists = [];
    const real = window.fetch;
    window.fetch = (input, init) => {
      if (String(input instanceof Request ? input.url : input).endsWith("/app/api/devices")) {
        window.__lists.push(Date.now());
      }
      return real(input, init);
    };
  }, tokens);
  await own.clock.install();
  // The page's timers still pending that read the list again, each by when it is due, over
  // the fake clock's; and the reads they started not yet handled, each as the promise its
  // timer's callback returns.
  await own.addInitScript(() => {
    const [set, clear] = [window.setTimeout, window.clearTimeout];
    window.__pending = new Map();
    window.__reads = new Set();
    window.setTimeout = (callback, ms, ...rest) => {
      const settles = String(callback).includes('redraw("devices")');
      const id = set(() => {
        window.__pending.delete(id);
        const read = callback(...rest);
        if (settles) {
          if (typeof read?.then !== "function") {
            throw new Error("a settle timer's callback returned no promise of its read");
          }
          const done = () => window.__reads.delete(read);
          window.__reads.add(read);
          read.then(done, done);
        }
      }, ms);
      if (settles) {
        window.__pending.set(id, Date.now() + ms);
      }
      return id;
    };
    window.clearTimeout = (id) => {
      window.__pending.delete(id);
      clear(id);
    };
  });
  const state = { answers: [] };
  await own.route("**/app/api/devices", (route) => route.fulfill({
    json: state.answers.length > 1 ? state.answers.shift() : state.answers[0] }));
  await own.route("**/app/api/devices/answer", (route) => route.fulfill({
    json: { user_code: route.request().postDataJSON().user_code } }));
  await own.route("**/app/api/devices/revoke", (route) => route.fulfill({ json: {} }));
  return {
    own, close: () => apart.close(),
    /** The list opened, answering `answers` from then on. */
    async opened(answers) {
      state.answers = answers;
      await own.goto("about:blank");
      await own.goto(`${ORIGIN}/app#devices`);
      await own.getByRole("heading", { name: "Your computers" }).waitFor();
      await own.clock.pauseAt(await own.evaluate(() => Date.now()) + 1_000);
    },
    /**
     * `name`'s pairing approved, and the list it read then drawn without it: that draw and
     * the settle timer it sets are one step of the page's.
     */
    async approve(name) {
      const asking = own.locator("li", { hasText: `calling itself ${name}` });
      await asking.getByRole("button", { name: "Pair it" }).click();
      await own.locator(".message.good", { hasText: `Paired ${name}.` }).waitFor();
      await asking.waitFor({ state: "detached" });
    },
    /** The clock run on by `ms`, to each settle timer due in turn and the read it starts. */
    async after(ms) {
      const until = await own.evaluate(() => Date.now()) + ms;
      let now;
      do {
        await own.clock.runFor(await own.evaluate((end) =>
          Math.min(end, ...window.__pending.values()) - Date.now(), until));
        now = await own.evaluate(() => Promise.all(window.__reads).then(() => Date.now()));
      } while (now < until);
    },
    /** When on the page's clock it asked for the list, each time so far. */
    asked: () => own.evaluate(() => window.__lists),
    pending: () => own.evaluate(() => window.__pending.size),
  };
}

/** A pairing waiting for the owner, by its computer's name. */
const asking = (name, code) => ({ user_code: code, name, os: "linux", created_at: 1,
                                  state: "pending", fingerprint: null,
                                  fingerprint_file: null, replaces: null });
/**
 * A paired computer, `id`, as the list says it: seen when, on or not, what it installed, and
 * whether it keeps runs to their own paths, said with its install.
 */
const computer = (id, name, seen, present, install,
                  confined = install === null ? null : "held") => ({
  device_id: id, name, os: "linux", paired_at: 1, seen_at: seen, revoked_at: null, present,
  install, confined });
const LAPTOP = asking("Laptop", "WDJB-MJHT");
const DESK = asking("Desk", "KQRT-VXZB");

test("after an approval the list reads itself again until its computer settles, the owner " +
     "leaves, or two minutes pass, and leaves no timer running", { timeout: 60_000 },
     async () => {
  const at = await settlingPage();
  try {
    // Settles: not listed yet, never seen, seen but not on (its attach marks it seen before
    // its socket opens), on with nothing said, off again (a dropped link, to open again),
    // then what it installed.
    await at.opened([{ devices: [], pairings: [LAPTOP] }, { devices: [], pairings: [] },
                     { devices: [computer("dev_l", "Laptop", null, false, null)], pairings: [] },
                     { devices: [computer("dev_l", "Laptop", 5, false, null)], pairings: [] },
                     { devices: [computer("dev_l", "Laptop", 5, true, null)], pairings: [] },
                     { devices: [computer("dev_l", "Laptop", 5, false, null)], pairings: [] },
                     { devices: [computer("dev_l", "Laptop", 5, true, "missing")],
                       pairings: [] }]);
    await at.approve("Laptop");
    // Every three seconds, not sooner.
    await at.own.getByText("No computer is paired.").waitFor();
    const approvedAt = await at.asked();
    await at.after(2_999);
    assert.deepEqual(await at.asked(), approvedAt);
    await at.after(1);
    for (const shown of ["not seen yet", "off now", "on now", "off now"]) {
      await at.own.getByText(shown).waitFor();
      assert.equal(await at.pending(), 1);
      await at.after(3_000);
    }
    await at.own.getByText("Its protected copy of TinyAssets isn't installed").waitFor();
    const settled = await at.asked();
    assert.equal(await at.pending(), 0);
    await at.after(9_000);
    assert.deepEqual(await at.asked(), settled);

    // Left: the owner goes elsewhere while it waits, and the list is read no more.
    await at.opened([{ devices: [], pairings: [LAPTOP] }, { devices: [], pairings: [] }]);
    await at.approve("Laptop");
    await at.own.getByText("No computer is paired.").waitFor();
    assert.equal(await at.pending(), 1);
    await at.own.evaluate(() => { location.hash = "#keys"; });
    await at.own.getByRole("heading", { name: "API keys" }).waitFor();
    assert.equal(await at.pending(), 0);
    const left = await at.asked();
    await at.after(9_000);
    assert.deepEqual(await at.asked(), left);

    // Never comes on: read every three seconds from the approval up to two minutes after it,
    // then no more.
    await at.opened([{ devices: [], pairings: [LAPTOP] }, { devices: [], pairings: [] }]);
    await at.approve("Laptop");
    await at.own.getByText("No computer is paired.").waitFor();
    const started = await at.asked();
    await at.after(120_000);
    const ceiling = await at.asked();
    assert.deepEqual(ceiling.slice(started.length).map((read) => read - started.at(-1)),
                     Array.from({ length: 120_000 / 3_000 }, (_, i) => (i + 1) * 3_000));
    assert.equal(await at.pending(), 0);
    await at.after(9_000);
    assert.deepEqual(await at.asked(), ceiling);
  } finally {
    await at.close();
  }
});

test("a settle window waits for its own computer alone: a replaced one, a removed one, an " +
     "older one never seen, another tab's and a second approval change none of it",
     { timeout: 60_000 },
     async () => {
  const at = await settlingPage();
  const old = computer("dev_old", "Laptop", 5, true, "proven");
  /** The row of the computer named `name` (another row's words may hold it). */
  const named = (name) => at.own.locator("li", { has: at.own.locator("b", {
    hasText: new RegExp(`^${name}$`) }) });
  try {
    // A pairing that replaces a computer: the old row goes, and the new one settles.
    await at.opened([{ devices: [old], pairings: [{ ...LAPTOP, replaces: "Laptop" }] },
                     { devices: [old], pairings: [] },
                     { devices: [computer("dev_new", "Laptop", null, false, null)],
                       pairings: [] },
                     { devices: [computer("dev_new", "Laptop", 7, true, "proven")],
                       pairings: [] }]);
    await at.approve("Laptop");
    await at.after(3_000);
    await at.own.getByText("not seen yet").waitFor();
    await at.after(3_000);
    await at.own.getByText("on now").waitFor();
    assert.equal(await at.pending(), 0);

    // Its computer removed while the window waits: the window ends.
    await at.opened([{ devices: [], pairings: [LAPTOP] },
                     { devices: [computer("dev_l", "Laptop", null, false, null)],
                       pairings: [] },
                     { devices: [], pairings: [] }]);
    await at.approve("Laptop");
    const row = at.own.locator("li", { hasText: "not seen yet" });
    await row.getByRole("button", { name: "Remove" }).click();
    await row.getByRole("button", { name: "Remove it" }).click();
    await at.own.locator(".message.good", { hasText: "Removed Laptop." }).waitFor();
    await at.own.getByText("No computer is paired.").waitFor();
    assert.equal(await at.pending(), 0);

    // A computer approved in another tab, of another name, listed and settled first: the
    // window waits on for its own.
    const elsewhere = computer("dev_d", "Desk", 6, true, "missing");
    await at.opened([{ devices: [], pairings: [LAPTOP] }, { devices: [], pairings: [] },
                     { devices: [elsewhere], pairings: [] },
                     { devices: [elsewhere, computer("dev_l", "Laptop", 5, true, "missing")],
                       pairings: [] }]);
    await at.approve("Laptop");
    await at.after(3_000);
    await named("Desk").getByText("on now").waitFor();
    assert.equal(await at.pending(), 1);
    await at.after(3_000);
    await named("Laptop").getByText("on now").waitFor();
    assert.equal(await at.pending(), 0);

    // An older computer never seen holds no new pairing's window open.
    const never = computer("dev_never", "Desk", null, false, null);
    await at.opened([{ devices: [never], pairings: [LAPTOP] }, { devices: [never], pairings: [] },
                     { devices: [never, computer("dev_l", "Laptop", 5, true, "missing")],
                       pairings: [] }]);
    await at.approve("Laptop");
    await at.after(3_000);
    await at.own.getByText("Its protected copy of TinyAssets isn't installed").waitFor();
    assert.equal(await at.pending(), 0);

    // Two quick approvals: each waits for its own, and the list reads on until both settle.
    await at.opened([{ devices: [], pairings: [LAPTOP, DESK] },
                     { devices: [], pairings: [DESK] }, { devices: [], pairings: [] },
                     { devices: [computer("dev_l", "Laptop", 5, true, "missing")],
                       pairings: [] },
                     { devices: [computer("dev_l", "Laptop", 5, true, "missing"),
                                 computer("dev_d", "Desk", 6, true, "missing")],
                       pairings: [] }]);
    await at.approve("Laptop");
    await at.approve("Desk");
    await at.after(3_000);
    await named("Laptop").getByText("on now").waitFor();
    assert.equal(await at.pending(), 1);
    await at.after(3_000);
    await named("Desk").getByText("on now").waitFor();
    assert.equal(await at.pending(), 0);
  } finally {
    await at.close();
  }
});

test("a read again that finds the list unchanged paints nothing over an open removal",
     { timeout: 60_000 }, async () => {
  const at = await settlingPage();
  const waiting = { devices: [computer("dev_l", "Laptop", null, false, null)], pairings: [] };
  try {
    await at.opened([{ devices: [], pairings: [LAPTOP] }, waiting]);
    await at.approve("Laptop");
    const row = at.own.locator("li", { hasText: "not seen yet" });
    await row.getByRole("button", { name: "Remove" }).click();
    await row.getByRole("button", { name: "Remove it" }).waitFor();
    const before = await at.asked();
    await at.after(3_000);
    assert.equal((await at.asked()).length, before.length + 1);
    assert.equal(await row.getByRole("button", { name: "Remove it" }).count(), 1);
  } finally {
    await at.close();
  }
});

test("a redraw that fails while its section loads again leaves the page drawn, never loading",
     { timeout: 60_000 }, async () => {
  const asked = await pairAsk({ name: "Failing", os: "linux" });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  await page.goto(new URL(asked.body.verification_uri_complete).href);
  const row = page.locator("li", { hasText: asked.body.user_code });
  await row.getByText(/^This is the code from the link you opened/).waitFor();
  // The answer held; the list asked three times after: the owner's move to the whole list
  // (held, so it is still loading), the answer's redraw (it fails), then a draw of the place.
  let letAnswer;
  const answerGate = new Promise((resolve) => { letAnswer = resolve; });
  let answerHeld;
  const answerAsked = new Promise((resolve) => { answerHeld = resolve; });
  const answer = async (route) => {
    answerHeld();
    await answerGate;
    await route.fallback();
  };
  let letLoading;
  const loadingGate = new Promise((resolve) => { letLoading = resolve; });
  let listsAsked = 0;
  let loadingAsked;
  const loading = new Promise((resolve) => { loadingAsked = resolve; });
  const lists = async (route) => {
    listsAsked += 1;
    if (listsAsked === 1) {
      loadingAsked();
      await loadingGate;
      await route.fallback();
    } else if (listsAsked === 2) {
      await route.fulfill({ status: 500, json: { error: "the list failed" } });
    } else {
      await route.fallback();
    }
  };
  await page.route("**/app/api/devices/answer", answer);
  await page.route("**/app/api/devices", lists);
  try {
    await row.getByRole("button", { name: "Not mine" }).click();
    await answerAsked;
    await page.evaluate(() => { location.hash = "#devices"; });
    await loading;
    letAnswer();
    await page.locator("#notice .message.bad", { hasText: "That did not go through" }).waitFor();
    await page.getByText("No computer is asking to pair.").waitFor();
    assert.equal(await page.getByText("Loading…").count(), 0);
    assert.equal(listsAsked, 3);
  } finally {
    letAnswer();
    letLoading();
    await page.unroute("**/app/api/devices", lists);
    await page.unroute("**/app/api/devices/answer", answer);
  }
  // The held list, let go last, is past its turn: it draws nothing over the page.
  assert.equal(await page.getByText("No computer is asking to pair.").count(), 1);
});

test("a screen still loading never paints over the signed-out view",
     { timeout: 60_000 }, async () => {
  await page.goto(`${ORIGIN}/app#home`);
  await page.getByRole("heading", { name: "Home", exact: true }).waitFor();
  await holding("**/app/api/grants", async (grants) => {
    const from = await parsedSoFar();
    await page.goto(`${ORIGIN}/app#keys`);
    await grants.first;
    // Signed out while API keys still loads; then its answer comes.
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: "Your TinyAssets" }).waitFor();
    const answered = page.waitForResponse((response) =>
      response.url().endsWith("/app/api/grants"));
    await grants.release();
    await answered;
    // The keys screen's answer handled.
    await handled(from, ["/app/api/grants"]);
  });
  assert.equal(await page.getByRole("heading", { name: "Your TinyAssets" }).count(), 1);
  assert.equal(await page.getByRole("heading", { name: "API keys", exact: true }).count(), 0);
});

test("the app made no third-party request and threw nothing", () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  // The app's own tab: only the two hand-offs the owner is sent to leave the origin, each a
  // top-level navigation (the attack tests' own pages are theirs).
  const elsewhere = seen.filter((r) => r.main && !r.url.startsWith(`${ORIGIN}/`));
  for (const request of elsewhere) {
    assert.ok(request.navigation && request.type === "document", request.url);
    assert.ok(request.url.startsWith(`${UPSTREAM}/authorize?`)
              || request.url.startsWith(`${SOURCE_AUTH}/authorize?`), request.url);
  }
  assert.ok(seen.some((r) => r.url.startsWith(`${ORIGIN}/app/static/app.js`)));
});
