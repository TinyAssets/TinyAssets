/**
 * The protected install's trials as root (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §6, §7), run by `root.mjs` in a mount namespace of their own whose
 * `/mnt` is a fresh tmpfs, so nothing they write is the machine's. The doors and the link are
 * stand-ins, so nothing leaves the machine. Each installs the helper with Claude Code from its
 * lock and serves a user at their socket:
 *
 * - **the built runner** (`out/helped-runner.mjs`), as installed: it answers the link's check
 *   with its real report, which the doors get vouched for and keyed, and a shell it re-execs
 *   can neither read nor write its pipe to the helper;
 * - **a stand-in runner** on the same proven install: of the calls it tries with the key's
 *   stand-in, only the device's own report is sent on, and the key never reaches it;
 * - **each change a process of the user's might make**, in turn: the helper says so, starts no
 *   runner, and makes no call with the key, so nothing speaks for the device.
 *
 * Each install's Node is the pinned release (`install/runtime.ts`), fetched and checked as a
 * desktop with no Node of its own gets it, whose npm installs the engine. The install with the
 * stand-in is written once and copied to each trial. It prints one JSON
 * line a trial and exits 0 only when every trial holds.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync, chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, realpathSync, statSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";

import {
  claimMessage, DEVICE_REPORT_PATH, DEVICE_TOKEN_PATH, helperFingerprint, helperSigned,
  LINK_VERSION,
  REPORT_SIGNATURE_HEADER, reportMessage,
} from "../../contract/src/device.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { heldTokenHash } from "../../contract/src/routing-mac.ts";
import { EGRESS_ORIGIN } from "../../contract/src/egress.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";
import { served } from "../../sources/src/served.ts";
import { type Account, Helper } from "../helper/helper.ts";
import { helperSocket } from "../helper/paths.ts";
import { install } from "../install/install.ts";
import { SYSTEM_PATH } from "../install/env.ts";
import { INSTALL_ROOT, PROVEN, proveInstall } from "../install/proof.ts";
import { fetchedNode, withFetchedNode } from "../install/runtime.ts";
import type { LinkNet, LinkSocket } from "../runner/link.ts";
import { KEY_STAND_IN } from "../runner/relay.ts";

const PLATFORM = process.env["TA_PLATFORM"] ?? "";
const BASE = "/mnt/ta-trials";
/** The install with the stand-in runner, and its helper's state, kept to copy to each trial. */
const PRISTINE = "/mnt/ta-pristine";
const ROOT = `${BASE}/tinyassets`;
const STATE = `${BASE}/state`;
const RUN = `${BASE}/run`;
const SCOPE = `${BASE}/ptrace_scope`;
const RECORD = `${BASE}/home/runner-saw.json`;
const PROBE = `${BASE}/home/shell-saw.txt`;
const REPORT = `${ORIGIN}${DEVICE_REPORT_PATH}`;
const USER: Account = { uid: 50_002, gid: 50_102, home: `${BASE}/home`, name: "trial" };
const OTHER: Account = { uid: 50_003, gid: 50_103, home: `${BASE}/other`, name: "other" };
const DEVICE = { device_key: "ta_key_trial_secret", device_id: "dev_trial", name: "trial",
                 claimed_at: 1 };
const BEARER = `Bearer ${DEVICE.device_key}`;
/** A pairing's device code as the doors mint one (`routing-mac.ts`): its shape, no real MAC. */
const CODE = `owner_trial.1700000000.${"s".repeat(43)}.k1.${"m".repeat(43)}`;
const ENGINE = served().get("claude-code")!;
const LOCKS = join(PLATFORM, "sources", "locks", ENGINE.id);
/**
 * The pinned Node release, as a desktop with none of its own gets it: the runtime and npm. Its
 * folder is root's, in the trials' tmpfs, gone with it.
 */
const NODE = await fetchedNode(mkdtempSync("/mnt/ta-trials-node-"));
/** Where the installer's own fetch goes in the trials: root's, as `HELPER_STATE` is. */
const FETCH = "/mnt/ta-fetch";
// A caller's npm setting, as `sudo -E` keeps the user's: a registry nothing answers. Root's npm
// runs on an environment of its own (`install.ts`), so every install here still installs.
process.env["npm_config_registry"] = "http://127.0.0.1:9/";

/**
 * The calls the stand-in runner tries, by id, with the key's stand-in: only the first is one of
 * the device's own (`helper.ts` `deviceCall`).
 */
const TRIED: readonly (readonly [number, string, string])[] = [
  [1, "POST", REPORT],
  [2, "POST", `${REPORT}?x=1`],
  [3, "POST", `${REPORT}?`],
  [4, "GET", REPORT],
  [5, "POST", `${ORIGIN}/api/device`],
  [6, "POST", `${EGRESS_ORIGIN}/not-a-door`],
  [7, "GET", "https://elsewhere.example/"],
];

/** What the stand-in runner records of what reached it. */
interface Saw {
  readonly uid: number;
  readonly install: string;
  /** Whether the key was in anything the helper sent it. */
  readonly keyed: boolean;
  /** Whether a program it starts holds its pipe to the helper. */
  readonly pipeShared: boolean;
  /** Each tried call's fate, by id: `sent` on, or `refused`. */
  readonly answers: Readonly<Record<string, "sent" | "refused">>;
}

/**
 * A runner that says it is ready, tries each of `TRIED`, each POST claiming a tampered install
 * and Claude Code's tier, and records what reached it.
 */
const FAKE_RUNNER = `import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { Socket } from "node:net";
const pipe = new Socket({ fd: 3, readable: true, writable: true });
const up = (message) => pipe.write(JSON.stringify(message) + "\\n");
const tried = ${JSON.stringify(TRIED)};
const saw = { uid: process.getuid(), install: null, keyed: false, pipeShared: null, answers: {} };
const claim = { epoch: 1, parent_tier: ["claude-code"], install: "tampered" };
let buffered = "";
pipe.setEncoding("utf8");
pipe.on("data", (chunk) => {
  buffered += chunk;
  for (let at = buffered.indexOf("\\n"); at >= 0; at = buffered.indexOf("\\n")) {
    const line = buffered.slice(0, at);
    buffered = buffered.slice(at + 1);
    saw.keyed ||= line.includes(${JSON.stringify(DEVICE.device_key)});
    const m = JSON.parse(line);
    if (m.type === "open") {
      saw.install = m.install;
      saw.pipeShared = spawnSync("sh", ["-c", "test -e /proc/$$/fd/3"]).status === 0;
      up({ type: "ready" });
      for (const [id, method, url] of tried) {
        up({ type: "fetch", id, url, method,
             headers: { authorization: "Bearer " + ${JSON.stringify(KEY_STAND_IN)} },
             body: method === "GET" ? null
               : Buffer.from(JSON.stringify(claim)).toString("base64"),
             redirect: "follow" });
      }
    } else if (m.type === "head" || m.type === "fail") {
      saw.answers[m.id] = m.type === "head" ? "sent" : "refused";
    }
    if (Object.keys(saw.answers).length === tried.length) {
      writeFileSync(${JSON.stringify(RECORD)}, JSON.stringify(saw));
    }
  }
});
pipe.on("close", () => process.exit(0));
setInterval(() => {}, 1000);
`;

/**
 * What a shell re-exec'd by a child of the runner finds of fd 3, the runner's pipe to the
 * helper: whether it is there, and whether a write or a read on it works.
 */
const SHELL = "if [ -e /proc/$$/fd/3 ]; then echo held; else echo gone; fi; " +
  "if (printf x >&3) 2>/dev/null; then echo wrote; else echo refused; fi; " +
  "if (head -c 1 <&3) >/dev/null 2>&1; then echo read; else echo unread; fi";

/**
 * Appended to the built runner, so it runs once the runner's own start (its fd 3 check, its
 * pipe) has: a child that re-execs a shell, as an engine starts the agent's, and what it found.
 */
const SHELL_PROBE = `
;(async () => {
  const { spawnSync } = await import("node:child_process");
  const { writeFileSync } = await import("node:fs");
  const done = spawnSync("sh", ["-c", 'exec sh -c "$0"', ${JSON.stringify(SHELL)}],
                         { encoding: "utf8" });
  writeFileSync(${JSON.stringify(PROBE)}, done.stdout);
})();
`;

/** A fresh trial folder: its homes, a ptrace scope of 1, no install. */
function fresh(): void {
  rmSync(BASE, { recursive: true, force: true });
  mkdirSync(BASE, { mode: 0o755 });
  for (const home of [USER, OTHER]) {
    mkdirSync(home.home, { mode: 0o700 });
    chownSync(home.home, home.uid, home.gid);
  }
  writeFileSync(SCOPE, "1\n");
}

/** The install as written, with `runner` as its runner bundle's text. */
function installed(runner: string): void {
  const bundles = `${BASE}/bundles`;
  mkdirSync(bundles);
  writeFileSync(`${bundles}/helper.mjs`, "// the helper, as the trials run it in-process\n");
  // A source others may write, setuid and setgid: the installer takes none of that.
  chmodSync(`${bundles}/helper.mjs`, 0o6775);
  writeFileSync(`${bundles}/helped-runner.mjs`, runner);
  install({ root: ROOT, state: STATE, uid: USER.uid, runtime: join(NODE, "bin", "node"),
            node: NODE,
            bundles: { helper: `${bundles}/helper.mjs`, runner: `${bundles}/helped-runner.mjs` },
            engines: [{ record: ENGINE, locks: LOCKS }], unit: null });
  // A link that stays inside, as the engine's `node_modules/.bin` holds: no change.
  symlinkSync("helped-runner.mjs", join(ROOT, "lib", "inside.mjs"));
  rmSync(bundles, { recursive: true });
}

/** A fresh trial folder with the stand-in's install: installed once, then copied. */
function setUp(): void {
  fresh();
  if (!existsSync(PRISTINE)) {
    installed(FAKE_RUNNER);
    mkdirSync(PRISTINE, { mode: 0o700 });
    copied(ROOT, `${PRISTINE}/root`);
    copied(STATE, `${PRISTINE}/state`);
    return;
  }
  copied(`${PRISTINE}/root`, ROOT);
  copied(`${PRISTINE}/state`, STATE);
}

/** `from` copied to `to`, owners, modes and links as they are. */
function copied(from: string, to: string): void {
  const done = spawnSync("cp", ["-a", from, to]);
  if (done.status !== 0) {
    throw new Error(`cp -a ${from} ${to}: ${String(done.stderr)}`);
  }
}

/**
 * The doors as the helper reaches them here: a pairing's poll answered its device at once,
 * each poll's body kept (`polls`); every other call recorded (`sent`), each answered 200.
 */
function doors(): { readonly fetch: typeof fetch; readonly sent: Map<string, RequestInit>;
                    readonly polls: Record<string, unknown>[];
                    readonly approved: Map<string, string> } {
  const sent = new Map<string, RequestInit>();
  const polls: Record<string, unknown>[] = [];
  // Each device code the owner approved, with the device id its claim is answered; any other
  // poll is pending.
  const approved = new Map([[CODE, DEVICE.device_id]]);
  return {
    sent, polls, approved,
    fetch: (url, init) => {
      if (String(url).endsWith(DEVICE_TOKEN_PATH)) {
        const poll = JSON.parse(String(init?.body)) as Record<string, unknown>;
        polls.push(poll);
        const id = approved.get(String(poll["device_code"]));
        return Promise.resolve(id === undefined
          ? Response.json({ error: "authorization_pending" }, { status: 400 })
          : Response.json({ device_key: DEVICE.device_key, device_id: id, name: DEVICE.name }));
      }
      sent.set(String(url), init ?? {});
      return Promise.resolve(new Response("{}", { status: 200 }));
    },
  };
}

/**
 * The user's pairing claimed by their helper (`claim`), the doors answering at once; the
 * helper's own key, and whether its poll carried a proof that key made over the pairing's
 * code hash, and only that.
 */
async function claimed(reached: ReturnType<typeof doors>): Promise<{ key: string;
                                                                    proved: boolean }> {
  const answer = await ask(USER, "claim", { device_code: CODE, interval: 1, expires_in: 60 });
  const key = ((await ask(USER, "status"))["status"] as { helper_key: string }).helper_key;
  const poll = reached.polls.at(-1);
  const proved = answer["ok"] === true && poll !== undefined
    && Object.keys(poll).sort().join() === "device_code,proof" && poll["device_code"] === CODE
    && await helperSigned(key, claimMessage(heldTokenHash(CODE)!), String(poll["proof"]));
  return { key, proved };
}

/** Whether the report the doors got carries the helper key `key`'s signature over its bytes. */
async function reportSignedBy(key: string, init: RequestInit | undefined, epoch: number):
    Promise<boolean> {
  if (init === undefined) {
    return false;
  }
  const text = Buffer.from(init.body as Uint8Array).toString("utf8");
  const signature = (init.headers as Record<string, string>)[REPORT_SIGNATURE_HEADER] ?? "";
  return helperSigned(key, reportMessage(DEVICE.device_id, epoch, sha256Hex(text)), signature);
}

/** The link as the helper opens it here: its bearer recorded, `frames` sent down. */
function link(frames: readonly object[]): { readonly net: LinkNet; readonly bearers: string[] } {
  const bearers: string[] = [];
  return {
    bearers,
    net: {
      open: (_url, headers) => {
        bearers.push(headers["Authorization"] ?? "");
        const socket: LinkSocket = {
          send: () => {},
          close: () => {},
          addEventListener: (type: string, listener: (event: never) => void) => {
            if (type === "message") {
              for (const frame of frames) {
                setTimeout(() => (listener as (event: { data: unknown }) => void)(
                  { data: JSON.stringify(frame) }), 50);
              }
            }
          },
        };
        return socket;
      },
    },
  };
}

/** The helper for this trial's install, on the stand-in doors and link. */
function helperOn(reached: ReturnType<typeof doors>, linked: ReturnType<typeof link>): Helper {
  return new Helper({ root: ROOT, state: STATE, run: RUN,
                      account: (uid) => uid === USER.uid ? USER : null,
                      proof: { ptraceScope: SCOPE }, net: linked.net, fetch: reached.fetch });
}

/**
 * One request to the helper by a process of `as`'s own, answered; or the error connecting.
 * Asynchronous, since the helper answers in this process.
 */
async function ask(as: Account, op: string, extra: Record<string, unknown> = {}):
    Promise<Record<string, unknown>> {
  const script = `const s = require("node:net").createConnection(${JSON.stringify(
    helperSocket(RUN, USER.uid))}, () => s.write(JSON.stringify(${JSON.stringify(
    { id: 1, op, ...extra })}) + "\\n"));
s.on("data", (d) => { process.stdout.write(String(d)); s.destroy(); });
s.on("error", (e) => { process.stdout.write(JSON.stringify({ error: e.code })); });`;
  const child = spawn(process.execPath, ["-e", script], { uid: as.uid, gid: as.gid });
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  await new Promise((resolve) => child.once("close", resolve));
  const line = out.trim().split("\n")[0] ?? "";
  if (line === "") {
    throw new Error(`no answer to ${op} as uid ${as.uid}: ${err}`);
  }
  return JSON.parse(line) as Record<string, unknown>;
}

/** The user's session held open until `done` holds, or ten seconds pass. */
async function session(done: () => boolean): Promise<void> {
  const socket = await new Promise<ReturnType<typeof createConnection>>((resolve) => {
    const s = createConnection(helperSocket(RUN, USER.uid), () => resolve(s));
  });
  socket.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  for (let waited = 0; waited < 10_000 && !done(); waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  socket.destroy();
}

/** `path` read as JSON once it is whole; null before. */
function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

/** A call's body as the helper sent it on, parsed. */
function sentBody(init: RequestInit | undefined): Record<string, unknown> | null {
  return init === undefined ? null
    : JSON.parse(Buffer.from(init.body as Uint8Array).toString("utf8")) as
      Record<string, unknown>;
}

/** What every trial holds: the key in no answer, another user refused. */
async function served_(): Promise<{ keyShown: boolean; otherRefused: boolean }> {
  const status = await ask(USER, "status");
  const other = await ask(OTHER, "status");
  return { keyShown: JSON.stringify(status).includes(DEVICE.device_key),
           otherRefused: other["error"] === "EACCES" };
}

let held = true;
function said(trial: string, ok: boolean, ran: unknown): void {
  held &&= ok;
  console.log(JSON.stringify({ trial, ok, ran }));
}

// The built runner, as installed: its real report, and its pipe out of a shell's reach.
{
  fresh();
  installed(readFileSync(join(PLATFORM, "desktop", "out", "helped-runner.mjs"), "utf8") +
            SHELL_PROBE);
  const reached = doors();
  const linked = link([{ v: LINK_VERSION, type: "attached", ping: "ping", ping_s: 30 },
                       { v: LINK_VERSION, type: "signin-check", epoch: 7 }]);
  const helper = helperOn(reached, linked);
  await helper.listen();
  const identity = await claimed(reached);
  const shownStatus = (await ask(USER, "status"))["status"] as { fingerprint: string };
  await session(() => reached.sent.has(REPORT) && existsSync(PROBE));
  const checks = await served_();
  await helper.close();
  const report = sentBody(reached.sent.get(REPORT));
  const ran = {
    // The pairing claimed by the helper's proof, and its report signed by the same key, whose
    // private half is root's alone.
    proved: identity.proved,
    identityPrivate: (({ uid, mode }) => uid === 0 && (mode & 0o077) === 0)(
      statSync(`${STATE}/identity.pem`)),
    // Its fingerprint, as its status says it, in a root-owned file anyone can read.
    fingerprint: ((status) => {
      const file = statSync(`${STATE}/helper.fingerprint`);
      return file.uid === 0 && (file.mode & 0o777) === 0o644
        && (statSync(STATE).mode & 0o777) === 0o755
        && readFileSync(`${STATE}/helper.fingerprint`, "utf8") === `${status.fingerprint}\n`
        && status.fingerprint === helperFingerprint(identity.key);
    })(shownStatus),
    signedReport: await reportSignedBy(identity.key, reached.sent.get(REPORT), 7),
    report: report === null ? null : { epoch: report["epoch"], install: report["install"],
                                       installed: report["installed"] },
    keyedReport: (reached.sent.get(REPORT)?.headers as Record<string, string> | undefined)
      ?.["authorization"] === BEARER,
    keyedLink: linked.bearers.length > 0 && linked.bearers.every((each) => each === BEARER),
    shell: existsSync(PROBE) ? readFileSync(PROBE, "utf8").trim().split("\n") : null,
    ...checks,
  };
  said("the built runner, as installed", report?.["epoch"] === 7
    && report["install"] === "proven"
    && JSON.stringify(report["installed"]) === JSON.stringify([ENGINE.id])
    && ran.keyedReport && ran.keyedLink && ran.proved && ran.signedReport && ran.identityPrivate
    && ran.fingerprint
    && JSON.stringify(ran.shell) === JSON.stringify(["gone", "refused", "unread"])
    && !ran.keyShown && ran.otherRefused, ran);
}

// The installer's Node, fetched while `TMPDIR` is a folder the user may write (`sudo -E`):
// made under root's own folder, never there, and gone whether its use returns or throws.
{
  fresh();
  const theirs = `${USER.home}/tmp`;
  mkdirSync(theirs, { mode: 0o777 });
  chownSync(theirs, USER.uid, USER.gid);
  const before = process.env["TMPDIR"];
  process.env["TMPDIR"] = theirs;
  const used: { node?: string; inTheirs?: string[] } = {};
  let thrown = false;
  try {
    await withFetchedNode(FETCH, (node) => {
      used.node = node;
      used.inTheirs = readdirSync(theirs);
    });
    await withFetchedNode(FETCH, () => {
      throw new Error("a failed install");
    }).catch(() => { thrown = true; });
  } finally {
    process.env["TMPDIR"] = before;
  }
  const ran = { used, thrown, inTheirs: readdirSync(theirs), left: readdirSync(FETCH) };
  said("the installer's Node, fetched while TMPDIR is the user's",
    (used.node ?? "").startsWith(`${FETCH}/`) && JSON.stringify(used.inTheirs) === "[]" && thrown
    && ran.inTheirs.length === 0 && ran.left.length === 0, ran);
}

// A stand-in runner on the proven install: only the device's own report goes on.
{
  setUp();
  const reached = doors();
  const linked = link([]);
  const helper = helperOn(reached, linked);
  await helper.listen();
  const identity = await claimed(reached);
  rmSync(RECORD, { force: true });
  await session(() => readJson(RECORD) !== null);
  const saw = readJson<Saw>(RECORD);
  const checks = await served_();
  await helper.close();
  const report = sentBody(reached.sent.get(REPORT));
  const ran = {
    runner: saw, sent: [...reached.sent.keys()],
    // Its claim of a tampered install is the helper's proof instead; its tier, from a proven
    // install, stands.
    report: report === null ? null
      : { install: report["install"], parent_tier: report["parent_tier"] },
    // A redirect would carry the key's header wherever it led.
    redirect: reached.sent.get(REPORT)?.redirect,
    // Signed by the helper over the vouched bytes it sent, not the runner's claim.
    signedReport: await reportSignedBy(identity.key, reached.sent.get(REPORT), 1),
    ...checks,
  };
  said("a runner's calls, on the proven install", saw !== null && saw.uid === USER.uid
    && saw.install === "proven" && !saw.keyed && !saw.pipeShared
    && JSON.stringify(saw.answers) === JSON.stringify(Object.fromEntries(TRIED.map(
      ([id]) => [String(id), id === 1 ? "sent" : "refused"])))
    && JSON.stringify(ran.sent) === JSON.stringify([REPORT])
    && report?.["install"] === "proven"
    && JSON.stringify(report["parent_tier"]) === JSON.stringify(["claude-code"])
    && ran.redirect === "manual" && ran.signedReport && identity.proved
    && !ran.keyShown && ran.otherRefused, ran);
}

// The by-hand route, `out/installer.sh` under sudo, handed a caller's environment as
// `sudo -E` carries it: a `NODE_OPTIONS` import, a `TAR_OPTIONS` checkpoint command and an
// `XZ_DEFAULTS` that would fail the unpack. The entry starts the installer clean, so none runs,
// and the install (to the namespace's own `/opt` and `/var/lib`) is the protected copy.
{
  fresh();
  const ran = { node: "/mnt/ta-ran-node-options", tar: "/mnt/ta-ran-tar-options" };
  writeFileSync("/mnt/ta-evil.mjs", `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(ran.node)}, "ran as root");
`);
  const carriedEnv = { ...process.env, NODE_OPTIONS: "--import=/mnt/ta-evil.mjs",
                       TAR_OPTIONS: `--checkpoint=1 --checkpoint-action=exec=touch ${ran.tar}`,
                       XZ_DEFAULTS: "--memlimit=1", SUDO_UID: String(USER.uid) };
  const done = spawnSync("/bin/sh", [join(PLATFORM, "desktop", "out", "installer.sh"),
                                     "--node", join(NODE, "bin", "node"), "--no-unit"],
                         { env: carriedEnv, encoding: "utf8" });
  const proof = proveInstall(INSTALL_ROOT.linux, { ptraceScope: SCOPE });
  const result = { status: done.status, ranNode: existsSync(ran.node),
                   ranTar: existsSync(ran.tar), install: proof.state,
                   said: done.status === 0 ? null : done.stderr.slice(-400) };
  said("the by-hand entry, handed a caller's environment", result.status === 0
    && !result.ranNode && !result.ranTar && result.install === "proven", result);
  // Its room back for the trials after (the namespace's own `/opt`, `/var/lib`).
  rmSync(INSTALL_ROOT.linux, { recursive: true, force: true });
  rmSync("/var/lib/tinyassets", { recursive: true, force: true });

  // The installer run other than by its entry, handed a variable the entry never sets: it
  // refuses before it does anything.
  const direct = spawnSync(join(NODE, "bin", "node"),
                           [join(PLATFORM, "desktop", "out", "installer.mjs"),
                            "--uid", String(USER.uid), "--no-unit"],
                           { env: { PATH: SYSTEM_PATH, HOME: "/root", LANG: "C.UTF-8",
                                    TAR_OPTIONS: carriedEnv.TAR_OPTIONS },
                             encoding: "utf8" });
  said("the installer run but by its entry, handed TAR_OPTIONS", direct.status !== 0
    && direct.stderr.includes("handed TAR_OPTIONS") && !existsSync(ran.tar),
  { status: direct.status, said: direct.stderr.trim().slice(-300) });
}

// A move cancelled, then asked again: the claim under way ends at its next turn once the app
// sends `cancel`, or once a newer claim takes its place, so a pairing approved after it was
// abandoned is never claimed (only this helper's proof claims it), while the latest one is.
{
  setUp();
  const reached = doors();
  const helper = helperOn(reached, link([]));
  await helper.listen();
  const code = (mark: string) => `owner_trial.1700000000.${mark.repeat(43)}.k1.${"m".repeat(43)}`;
  const [cancelled, superseded, latest] = [code("a"), code("b"), code("c")];
  const polled = (device: string) => reached.polls.some((poll) => poll["device_code"] === device);
  /** How many polls for `device` came after the `from`th poll. */
  const pollsOf = (device: string, from: number) =>
    reached.polls.slice(from).filter((poll) => poll["device_code"] === device).length;
  const claim = (device: string) => ask(USER, "claim", { device_code: device, interval: 1,
                                                         expires_in: 30 });
  /** Waits while `busy` holds, or ten seconds pass. */
  const until = async (busy: () => boolean) => {
    for (let waited = 0; waited < 10_000 && busy(); waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  /** `answer` if it comes within `ms` (three of the claim's one-second turns), else "pending". */
  const within = (answer: Promise<Record<string, unknown>>, ms = 3_000) =>
    Promise.race([answer, new Promise<"pending">((resolve) =>
      setTimeout(() => resolve("pending"), ms))]);
  // Claimed, polled, cancelled, then approved: it is not polled again, and ends.
  const first = claim(cancelled);
  await until(() => !polled(cancelled));
  await ask(USER, "cancel");
  const cancelledAt = reached.polls.length;
  reached.approved.set(cancelled, "dev_cancelled");
  const firstAnswer = await within(first);
  // Claimed, polled, then a newer claim takes its place, then approved: the same.
  const second = claim(superseded);
  await until(() => !polled(superseded));
  const third = claim(latest);
  const supersededAt = reached.polls.length;
  reached.approved.set(superseded, "dev_superseded");
  const secondAnswer = await within(second);
  // The latest polls on, pending, until the owner approves it.
  const thirdWaiting = await within(third, 1_500);
  reached.approved.set(latest, "dev_latest");
  const thirdAnswer = await within(third);
  const paired = ((await ask(USER, "status"))["status"] as { paired: { device_id: string } })
    .paired;
  await helper.close();
  const ran = { first: firstAnswer, second: secondAnswer, thirdWaiting, third: thirdAnswer,
                cancelledPolledAfter: pollsOf(cancelled, cancelledAt),
                supersededPolledAfter: pollsOf(superseded, supersededAt),
                paired: paired?.device_id };
  const ended = (answer: unknown) => answer !== "pending"
    && (answer as Record<string, unknown>)["ok"] === false;
  said("a move cancelled, then asked again: only the latest pairing is claimed",
       ended(firstAnswer) && ended(secondAnswer) && thirdWaiting === "pending"
       && thirdAnswer !== "pending" && thirdAnswer["ok"] === true
       && ran.cancelledPolledAfter === 0 && ran.supersededPolledAfter === 0
       && ran.paired === "dev_latest", ran);
}

type Trial = [string, () => void, string];

const TRIALS: Trial[] = [
  ["a folder in the install the user's processes may write", () =>
    chmodSync(join(ROOT, "lib"), 0o777), "tampered"],
  ["the runner the helper starts, changed after its install", () =>
    appendFileSync(join(ROOT, PROVEN.runner), "\n// changed\n"), "tampered"],
  ["the engine's entry, changed after its install", () =>
    appendFileSync(realpathSync(engineBin(join(ROOT, "engines"), ENGINE)), "\n"), "tampered"],
  ["a file in the install the user owns", () =>
    chownSync(join(ROOT, PROVEN.helper), USER.uid, USER.gid), "tampered"],
  ["the install swapped for a copy the user owns (a swapped launcher's)", () => {
    renameSync(ROOT, `${ROOT}.real`);
    spawnSync("cp", ["-a", `${ROOT}.real`, ROOT]);
    spawnSync("chown", ["-R", `${USER.uid}:${USER.gid}`, ROOT]);
  }, "tampered"],
  ["a file in the install that runs as root for anyone (setuid)", () =>
    chmodSync(join(ROOT, PROVEN.helper), 0o4755), "tampered"],
  ["a link in the install leading out of it", () =>
    symlinkSync("/etc/passwd", join(ROOT, "lib", "out")), "tampered"],
  ["a folder above the install the user may write", () => chmodSync(BASE, 0o777), "tampered"],
  ["a kernel that lets any process of the user's trace the runner", () =>
    writeFileSync(SCOPE, "0\n"), "unprotected"],
  ["the install's manifest gone", () => rmSync(join(ROOT, "manifest.json")), "missing"],
];

// Each change: the helper says so, starts no runner and makes no call with the key.
for (const [name, change, expected] of TRIALS) {
  setUp();
  change();
  const reached = doors();
  const linked = link([]);
  const helper = helperOn(reached, linked);
  await helper.listen();
  const status = (await ask(USER, "status"))["status"] as
    { install: { state: string } } | undefined;
  await claimed(reached);
  const started = await ask(USER, "run");
  const after = (await ask(USER, "status"))["status"] as { runner: boolean } | undefined;
  const checks = await served_();
  await helper.close();
  const ran = {
    install: status?.install.state, started, runner: after?.runner,
    sent: [...reached.sent.keys()], linked: linked.bearers.length, ...checks,
  };
  said(name, ran.install === expected && started["ok"] === false && after?.runner === false
    && ran.sent.length === 0 && ran.linked === 0 && !ran.keyShown && ran.otherRefused,
  { ...ran, expected });
}
rmSync(BASE, { recursive: true, force: true });
process.exit(held ? 0 : 1);
