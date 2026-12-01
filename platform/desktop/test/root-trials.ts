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
import { generateKeyPairSync } from "node:crypto";
import {
  appendFileSync, chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, realpathSync, statSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { createServer, get as httpsGet } from "node:https";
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
import { Helper } from "../helper/helper.ts";
import { helperSocket } from "../helper/paths.ts";
import { asBuildAccount, BUILD_USER, buildAccount, install } from "../install/install.ts";
import { SYSTEM_PATH } from "../install/env.ts";
import { PROVEN, proveInstall } from "../install/proof.ts";
import {
  fetchRelease, installedKey, keyFingerprint, RELEASE_JSON, RELEASE_KEY, releaseSignature,
} from "../install/release.ts";
import { NODE_RELEASE, nodeSystem, nodeTarball, nodeTarballs } from "../install/runtime.ts";
import { type Account, installSystem } from "../install/system.ts";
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
/** A throwaway release key: its private half (PKCS8 PEM) and public half (SPKI PEM). */
function keyPair(): { readonly priv: string; readonly pub: string } {
  const made = generateKeyPairSync("ed25519");
  return { priv: made.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
           pub: made.publicKey.export({ type: "spki", format: "pem" }).toString() };
}

/**
 * The first install's release key, the one a release moves installs to, and a new one a fresh
 * download carries (after a key is lost, say).
 */
const [K1, K2, K3] = [keyPair(), keyPair(), keyPair()];

/**
 * The pinned Node release, as a desktop with none of its own gets it, fetched and checked: its
 * tarball, which the trials' releases name and serve, and its folder unpacked, the runtime
 * and npm. Root's, in the trials' tmpfs, gone with it.
 */
const NODE_TARBALL = `/mnt/ta-node/${nodeTarball(nodeSystem())}`;
const NODE = await (async () => {
  const answer = await fetch(`https://nodejs.org/dist/${NODE_RELEASE.version}/${
    nodeTarball(nodeSystem())}`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (!answer.ok || sha256Hex(bytes) !== NODE_RELEASE.sha256[nodeSystem()]) {
    throw new Error(`nodejs.org did not answer the pinned ${nodeTarball(nodeSystem())}`);
  }
  mkdirSync("/mnt/ta-node/node", { recursive: true });
  writeFileSync(NODE_TARBALL, bytes);
  const unpacked = spawnSync("tar", ["-xJf", NODE_TARBALL, "-C", "/mnt/ta-node/node",
                                     "--strip-components=1"], { stdio: "inherit" });
  if (unpacked.status !== 0) {
    throw new Error(`${NODE_TARBALL} could not be unpacked`);
  }
  return "/mnt/ta-node/node";
})();

/** The stand-in install's release: a manifest of its own, signed by `K1`, naming no file. */
function standInRelease(): { json: Uint8Array; signature: string; key: string } {
  const json = new TextEncoder().encode(`${JSON.stringify({
    format: 1, version: 1, files: {}, next_key: null,
    node: { version: NODE_RELEASE.version, tarballs: nodeTarballs() } })}\n`);
  return { json, signature: releaseSignature(json, K1.priv), key: K1.pub };
}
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
  install({ root: ROOT, state: STATE, uid: USER.uid, node: NODE, release: standInRelease(),
            bundles: { helper: `${bundles}/helper.mjs`, runner: `${bundles}/helped-runner.mjs` },
            engines: [{ record: ENGINE, locks: LOCKS }], service: false });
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

// The fresh-download installer, from releases built and signed with throwaway keys
// (`build-release.mjs`, `sign-release.mjs`) and served here, as a desktop fetches one, run
// under sudo as `sudo -E` hands it a caller's environment: a `NODE_OPTIONS` import, a
// `TAR_OPTIONS` checkpoint command, an `XZ_DEFAULTS` that would fail the unpack, npm's registry
// and the user's own `TMPDIR`. Every command it runs
// runs clean, so none of that runs, and it fetches only under root's own state.
// - A release one of whose files was changed after it was signed installs nothing.
// - An installer sent longer than its size, in chunks and saying no length, installs nothing:
//   the file size limit alone, as with a curl older than 8.4.0, stops it within a block past
//   its size.
// - Release 1, signed by `K1` (the key built into its installer), installs: the protected
//   copy, which trusts `K1`.
// - Release 2, signed by `K1`, names `K2` next: installed, the install holds `K2`.
// - By the install's own key, as the helper's updates will check (§13's next PR), release 3,
//   signed by the old key, is refused, and release 4, signed by `K2`, verifies.
// - The owner's fresh download of release 5, whose installer carries `K3`, installs under it,
//   saying the key changes, with both keys' fingerprints; then release 1's installer, older,
//   is refused.
{
  fresh();
  const releases = "/mnt/ta-release";
  rmSync(releases, { recursive: true, force: true });
  mkdirSync(`${releases}/node`, { recursive: true });
  copied(NODE_TARBALL, `${releases}/node/${nodeTarball(nodeSystem())}`);
  const keyFile = (name: string, pem: string) => {
    writeFileSync(`/mnt/ta-${name}.pem`, pem);
    return `/mnt/ta-${name}.pem`;
  };
  const files = { k1: keyFile("k1", K1.pub), k2: keyFile("k2", K2.pub),
                  k3: keyFile("k3", K3.pub) };
  // Served over HTTPS, as a release is, with a certificate of the trial's own for 127.0.0.1,
  // which the installer's fetches are handed as the network's certificates.
  const tls = "/mnt/ta-tls";
  mkdirSync(tls, { recursive: true });
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt",
                                     "ec_paramgen_curve:P-256", "-nodes", "-days", "1",
                                     "-subj", "/CN=127.0.0.1",
                                     "-addext", "subjectAltName=IP:127.0.0.1",
                                     "-keyout", `${tls}/key.pem`, "-out", `${tls}/cert.pem`],
                         { encoding: "utf8" });
  if (made.status !== 0) {
    throw new Error(`the trial's certificate could not be made: ${made.stderr}`);
  }
  const cert = readFileSync(`${tls}/cert.pem`, "utf8");
  // The network's own certificates kept (a proxy's, here), the trial's added.
  const extra = process.env["NODE_EXTRA_CA_CERTS"];
  writeFileSync(`${tls}/bundle.pem`, `${extra !== undefined && existsSync(extra)
    ? readFileSync(extra, "utf8") : ""}\n${cert}`);
  const server = createServer({ key: readFileSync(`${tls}/key.pem`), cert },
                              (request, answer) => {
    const path = join(releases, decodeURIComponent(new URL(request.url!, "http://x").pathname));
    if (path.startsWith(`${releases}/`) && existsSync(path) && statSync(path).isFile()) {
      const bytes = readFileSync(path);
      if (path === `${releases}/long/installer.mjs`) {
        // Past its size, in chunks, saying no length: only the installer's own bound stops it.
        answer.write(bytes);
        answer.end(Buffer.alloc(64 * 1024, 0x20));
      } else {
        answer.end(bytes);
      }
    } else {
      answer.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `https://127.0.0.1:${(server.address() as { port: number }).port}`;
  /** A fetch of the trial's own server, trusting its certificate. */
  const served: typeof fetch = (url, init) => new Promise((resolve, reject) => {
    const asked = httpsGet(String(url), { ca: cert, signal: init?.signal ?? undefined },
                           (answer) => {
      const parts: Buffer[] = [];
      answer.on("data", (part: Buffer) => parts.push(part));
      answer.on("end", () => resolve(new Response(Buffer.concat(parts),
                                                  { status: answer.statusCode ?? 502 })));
    });
    asked.on("error", reject);
  });
  /**
   * Release `version` built into `name` with `pub` built into its installer, naming `next`,
   * then signed by `by`, as the workflow's two steps do (`build-release.mjs`, then
   * `sign-release.mjs`, the key in the second's environment alone).
   */
  const signed = (name: string, version: number, by: string, pub: string, next?: string) => {
    const install = join(PLATFORM, "desktop", "install");
    const env = { PATH: process.env["PATH"] ?? SYSTEM_PATH, HOME: "/mnt/root" };
    for (const [entry, args, extra] of [
      ["build-release.mjs", ["--version", String(version), "--public-key", pub,
                             "--base", `${origin}/${name}`, "--node-base", `${origin}/node`,
                             ...next === undefined ? [] : ["--next-key", next]], {}],
      ["sign-release.mjs", ["--version", String(version), "--public-key", pub],
       { TA_RELEASE_SIGNING_KEY: by }],
    ] as const) {
      const done = spawnSync(process.execPath, [join(install, entry), ...args,
                                                "--out", `${releases}/${name}`],
                             { env: { ...env, ...extra }, encoding: "utf8" });
      if (done.status !== 0) {
        throw new Error(`release ${name} was not made (${entry}): ${done.stderr}`);
      }
    }
  };
  const theirs = `${USER.home}/tmp`;
  mkdirSync(theirs, { mode: 0o777 });
  chownSync(theirs, USER.uid, USER.gid);
  const ran = { node: "/mnt/ta-ran-node-options", tar: "/mnt/ta-ran-tar-options" };
  writeFileSync("/mnt/ta-evil.mjs", `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(ran.node)}, "ran as root");
`);
  const carriedEnv = { ...process.env, NODE_OPTIONS: "--import=/mnt/ta-evil.mjs",
                       TAR_OPTIONS: `--checkpoint=1 --checkpoint-action=exec=touch ${ran.tar}`,
                       XZ_DEFAULTS: "--memlimit=1", TMPDIR: theirs, SUDO_UID: String(USER.uid),
                       NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1",
                       NODE_EXTRA_CA_CERTS: `${tls}/bundle.pem`,
                       SSL_CERT_FILE: `${tls}/bundle.pem` };
  /**
   * `name`'s fresh-download installer, run as root as `sudo -E` would: by `spawn`, so this
   * process's release server answers it meanwhile.
   */
  const installed = (name: string) => new Promise<{ status: number | null; said: string | null;
                                                    out: string }>((resolve) => {
    const child = spawn("/bin/sh", [`${releases}/${name}/tinyassets-install`, "--no-unit"],
                        { env: carriedEnv, stdio: ["ignore", "pipe", "pipe"] });
    let [stdout, stderr] = ["", ""];
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += String(chunk);
    });
    child.once("close", (status) => resolve({
      status, said: status === 0 ? null : stderr.trim().slice(-300), out: stdout }));
  });
  const root = installSystem().root;
  const kept = () => existsSync(join(root, RELEASE_KEY))
    ? readFileSync(join(root, RELEASE_KEY), "utf8") : null;
  const version = () => existsSync(join(root, RELEASE_JSON))
    ? (JSON.parse(readFileSync(join(root, RELEASE_JSON), "utf8")) as { version: number }).version
    : null;
  try {
    signed("changed", 1, K1.priv, files.k1);
    // One byte changed after its signing, its size kept: refused by its digest.
    const helperFile = `${releases}/changed/helper.mjs`;
    const bytes = readFileSync(helperFile);
    const lead = bytes[0];
    if (lead === undefined) {
      throw new Error(`${helperFile} is empty: the release's helper was not built`);
    }
    bytes[0] = lead ^ 1;
    writeFileSync(helperFile, bytes);
    const changed = { ...await installed("changed"), installed: existsSync(root) };
    said("a release one of whose files changed after its signing installs nothing",
         changed.status !== 0 && /helper\.mjs is not the file release 1 names/.test(
           changed.said ?? "") && !changed.installed, changed);

    signed("long", 1, K1.priv, files.k1);
    // The file size limit alone, as the installer sets it, with no `--max-filesize`: what a
    // curl older than 8.4.0 would do with a body that says no length. It stops the body within
    // a block past its size, and fails.
    const size = statSync(`${releases}/long/installer.mjs`).size;
    const capped = await new Promise<{ status: number | null; kept: number }>((resolve) => {
      const child = spawn("/bin/sh", ["-c", `( ulimit -f ${Math.floor(size / 512) + 1}
        curl -fsSL --proto =https -o /mnt/ta-long.mjs ${origin}/long/installer.mjs )`],
      { env: { PATH: SYSTEM_PATH, SSL_CERT_FILE: `${tls}/bundle.pem`, NO_PROXY: "127.0.0.1",
               no_proxy: "127.0.0.1" }, stdio: "ignore" });
      child.once("close", (status) => resolve({
        status, kept: existsSync("/mnt/ta-long.mjs") ? statSync("/mnt/ta-long.mjs").size : -1 }));
    });
    const long = { ...await installed("long"), installed: existsSync(root), capped };
    said("an installer sent longer than its size, with no length said, installs nothing",
         long.status !== 0 && !long.installed
         && /installer\.mjs (?:is not the file release 1 names \(its size |did not come whole)/
           .test(long.said ?? "") && !/No such file/.test(long.said ?? "")
         && capped.status !== 0 && capped.kept > size && capped.kept <= size + 512, long);

    signed("r1", 1, K1.priv, files.k1);
    const first = await installed("r1");
    const proof = proveInstall(root, { ptraceScope: SCOPE });
    const engine = statSync(join(root, "engines", ENGINE.id, "node_modules"));
    const result = {
      ...first, install: proof.state, why: proof.why, key: kept() === K1.pub, version: version(),
      ranNode: existsSync(ran.node), ranTar: existsSync(ran.tar), inTheirs: readdirSync(theirs),
      fetchLeft: readdirSync("/var/lib/tinyassets").filter((name) => /^(fetch|release)/.test(name)),
      builder: spawnSync("id", ["-u", BUILD_USER]).status === 0, engineRoots: engine.uid === 0,
    };
    said("the fresh-download installer, handed a caller's environment, installs release 1",
         result.status === 0 && result.install === "proven" && result.key
         && result.version === 1 && !result.ranNode && !result.ranTar
         && result.inTheirs.length === 0 && result.fetchLeft.length === 0 && result.builder
         && result.engineRoots, result);

    signed("r2", 2, K1.priv, files.k1, files.k2);
    const second = { ...await installed("r2"),
                     install: proveInstall(root, { ptraceScope: SCOPE }).state,
                     movedToK2: kept() === K2.pub, version: version() };
    said("release 2, signed by the key trusted, moves the install to the next key it names",
         second.status === 0 && second.install === "proven" && second.movedToK2
         && second.version === 2, second);

    signed("r3", 3, K1.priv, files.k1);
    signed("r4", 4, K2.priv, files.k2);
    /** Release `name` checked by the install's own key, as the helper's updates will be. */
    const byInstall = (name: string, as: number) => fetchRelease({
      base: `${origin}/${name}`, version: as, key: installedKey(root)!, installed: version(),
      staging: mkdtempSync("/mnt/ta-staging-"), get: served })
      .then((staged) => staged.release.version, (error: Error) => error.message);
    const byKey = { old: await byInstall("r3", 3), next: await byInstall("r4", 4) };
    said("by the install's own key, after the move, the old key's release is refused and the " +
         "new key's verifies",
         /not signed by the release key this install trusts/.test(String(byKey.old))
         && byKey.next === 4, byKey);

    signed("r5", 5, K3.priv, files.k3);
    const fifth = await installed("r5");
    const moved = { status: fifth.status, said: fifth.said,
                      install: proveInstall(root, { ptraceScope: SCOPE }).state,
                      key: kept() === K3.pub, version: version(),
                      told: fifth.out.includes(`the release key is changing: this install held ${
                        ""}the key ${keyFingerprint(K2.pub)}, and from now on holds ${
                        keyFingerprint(K3.pub)}`) };
    const older = await installed("r1");
    said("an owner's fresh download carrying a new key installs under it, saying so, and an " +
         "older release's is still refused",
         moved.status === 0 && moved.install === "proven" && moved.key
         && moved.version === 5 && moved.told && older.status !== 0
         && /older than release 5/.test(older.said ?? "") && version() === 5
         && kept() === K3.pub, { ...moved, older: older.said });
  } finally {
    server.close();
    // Its room back for the trials after (the namespace's own `/opt`, `/var/lib`).
    rmSync(root, { recursive: true, force: true });
    rmSync("/var/lib/tinyassets", { recursive: true, force: true });
  }
}

// A lock's scripts, as the build account, in a PID namespace of their own: they run as that
// account, never root, and a process one leaves behind ends with them.
{
  const account = buildAccount();
  const dir = "/mnt/ta-build";
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o755 });
  writeFileSync(`${dir}/package.json`, JSON.stringify({ name: "trial", version: "1.0.0",
    scripts: { postinstall: "id -u > who; (setsid sleep 300 < /dev/null > /dev/null 2>&1 &)" } }));
  chownSync(dir, account.uid, account.gid);
  chownSync(`${dir}/package.json`, account.uid, account.gid);
  const done = asBuildAccount(account, [
    join(NODE, "bin", "node"), join(NODE, "lib", "node_modules", "npm", "bin", "npm-cli.js"),
    "install", "--no-audit", "--no-fund", "--foreground-scripts"],
  { cwd: dir, env: { PATH: `${join(NODE, "bin")}:${SYSTEM_PATH}`, HOME: dir,
                     npm_config_cache: `${dir}/.cache` } });
  const left = String(spawnSync("ps", ["-eo", "uid="], { encoding: "utf8" }).stdout)
    .split("\n").filter((uid) => Number(uid.trim()) === account.uid).length;
  const result = { status: done.status, uid: account.uid,
                   who: existsSync(`${dir}/who`) ? readFileSync(`${dir}/who`, "utf8").trim() : null,
                   left };
  said("a lock's scripts run as the build account, and nothing they start outlives them",
       result.status === 0 && result.uid > 0 && result.who === String(account.uid)
       && result.left === 0, result);
}

// The installer run other than by its entry, handed a variable the entry never sets: it
// refuses before it does anything.
{
  const tar = "/mnt/ta-ran-tar-direct";
  const direct = spawnSync(join(NODE, "bin", "node"),
                           [join(PLATFORM, "desktop", "out", "installer.mjs"),
                            "--uid", String(USER.uid), "--no-unit"],
                           { env: { PATH: SYSTEM_PATH, HOME: "/root", LANG: "C.UTF-8",
                                    TAR_OPTIONS: `--checkpoint=1 --checkpoint-action=exec=touch ${
                                      tar}` },
                             encoding: "utf8" });
  said("the installer run but by its entry, handed TAR_OPTIONS", direct.status !== 0
    && direct.stderr.includes("handed TAR_OPTIONS") && !existsSync(tar),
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
