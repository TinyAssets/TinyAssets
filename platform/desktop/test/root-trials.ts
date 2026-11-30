/**
 * The protected install's trials as root (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §6, §7), run by `root.mjs` in a mount namespace of their own whose
 * `/mnt` is a fresh tmpfs, so nothing they write is the machine's. Each installs the helper and
 * a runner that records what reaches it, serves a user at their socket, and starts the runner
 * as that user. Then it changes one thing a process of the user's might, in turn, and shows
 * three things: the helper says so; the report the helper sends for the runner names that
 * state and no tier, whatever the runner claimed, so the device holds no rule kind; and the key
 * reaches no process of the user's. The doors and the link are stand-ins, so nothing leaves
 * the machine. The install holds Claude Code from its lock, fetched once and copied to each
 * trial. It prints one JSON line a trial and exits 0 only when every trial holds.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync, chmodSync, chownSync, existsSync, mkdirSync, readFileSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";

import { DEVICE_REPORT_PATH } from "../../contract/src/device.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";
import { served } from "../../sources/src/served.ts";
import { type Account, Helper } from "../helper/helper.ts";
import { helperSocket } from "../helper/paths.ts";
import { install } from "../install/install.ts";
import { PROVEN } from "../install/proof.ts";
import type { LinkNet, LinkSocket } from "../runner/link.ts";
import { KEY_STAND_IN } from "../runner/relay.ts";

const BASE = "/mnt/ta-trials";
/** The install as written, and its helper's state, kept to copy to each trial. */
const PRISTINE = "/mnt/ta-pristine";
const ROOT = `${BASE}/tinyassets`;
const STATE = `${BASE}/state`;
const RUN = `${BASE}/run`;
const SCOPE = `${BASE}/ptrace_scope`;
const RECORD = `${BASE}/home/runner-saw.json`;
const REPORT = `${ORIGIN}${DEVICE_REPORT_PATH}`;
const ELSEWHERE = "https://elsewhere.example/";
const USER: Account = { uid: 50_002, gid: 50_102, home: `${BASE}/home`, name: "trial" };
const OTHER: Account = { uid: 50_003, gid: 50_103, home: `${BASE}/other`, name: "other" };
const DEVICE = { device_key: "ta_key_trial_secret", device_id: "dev_trial", name: "trial",
                 claimed_at: 1 };
const ENGINE = served().get("claude-code")!;
const LOCKS = join(process.env["TA_PLATFORM"] ?? "", "sources", "locks", ENGINE.id);

/** What the stand-in runner records of what reached it. */
interface Saw {
  readonly uid: number;
  readonly install: string;
  /** Whether the key was in anything the helper sent it. */
  readonly keyed: boolean;
  /** Whether a program it starts holds its pipe to the helper. */
  readonly pipeShared: boolean;
  /** Its report's answer's status, and whether its call elsewhere was sent or refused. */
  readonly report: number;
  readonly elsewhere: "sent" | "refused";
  /** Whether a frame down the helper's link reached it. */
  readonly frame: boolean;
}

/**
 * A runner that says it is ready, then claims a proven install and Claude Code's tier in its
 * report, tries a call elsewhere with the key's stand-in, and records what reached it.
 */
const FAKE_RUNNER = `import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { Socket } from "node:net";
const pipe = new Socket({ fd: 3, readable: true, writable: true });
const up = (message) => pipe.write(JSON.stringify(message) + "\\n");
const saw = { uid: process.getuid(), install: null, keyed: false, pipeShared: null,
              report: null, elsewhere: null, frame: false };
const bearer = { authorization: "Bearer " + ${JSON.stringify(KEY_STAND_IN)} };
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
      const claim = { epoch: 1, parent_tier: ["claude-code"], install: "proven" };
      up({ type: "fetch", id: 1, url: ${JSON.stringify(REPORT)}, method: "POST",
           headers: bearer, body: Buffer.from(JSON.stringify(claim)).toString("base64"),
           redirect: "follow" });
      up({ type: "fetch", id: 2, url: ${JSON.stringify(ELSEWHERE)}, method: "GET",
           headers: bearer, body: null, redirect: "follow" });
    } else if (m.type === "head" && m.id === 1) {
      saw.report = m.status;
    } else if (m.id === 2 && (m.type === "head" || m.type === "fail")) {
      saw.elsewhere = m.type === "head" ? "sent" : "refused";
    } else if (m.type === "frame" && m.frame.type === "trial") {
      saw.frame = true;
    }
    if (saw.report !== null && saw.elsewhere !== null && saw.frame) {
      writeFileSync(${JSON.stringify(RECORD)}, JSON.stringify(saw));
    }
  }
});
pipe.on("close", () => process.exit(0));
setInterval(() => {}, 1000);
`;

/** A fresh trial folder, the install as written in it: installed once, then copied. */
function setUp(): void {
  rmSync(BASE, { recursive: true, force: true });
  mkdirSync(BASE, { mode: 0o755 });
  for (const home of [USER, OTHER]) {
    mkdirSync(home.home, { mode: 0o700 });
    chownSync(home.home, home.uid, home.gid);
  }
  writeFileSync(SCOPE, "1\n");
  if (!existsSync(PRISTINE)) {
    const bundles = `${BASE}/bundles`;
    mkdirSync(bundles);
    writeFileSync(`${bundles}/helper.mjs`, "// the helper, as the trials run it in-process\n");
    // A source others may write, setuid and setgid: the installer takes none of that.
    chmodSync(`${bundles}/helper.mjs`, 0o6775);
    writeFileSync(`${bundles}/helped-runner.mjs`, FAKE_RUNNER);
    install({ root: ROOT, state: STATE, uid: USER.uid, runtime: process.execPath,
              bundles: { helper: `${bundles}/helper.mjs`,
                         runner: `${bundles}/helped-runner.mjs` },
              engines: [{ record: ENGINE, locks: LOCKS }], unit: null });
    // A link that stays inside, as the engine's `node_modules/.bin` holds: no change.
    symlinkSync("helped-runner.mjs", join(ROOT, "lib", "inside.mjs"));
    mkdirSync(PRISTINE, { mode: 0o700 });
    copied(ROOT, `${PRISTINE}/root`);
    copied(STATE, `${PRISTINE}/state`);
    rmSync(bundles, { recursive: true });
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

/** The doors as the helper reaches them here: each call recorded, each answered 200. */
function doors(): { readonly fetch: typeof fetch; readonly sent: Map<string, RequestInit> } {
  const sent = new Map<string, RequestInit>();
  return {
    sent,
    fetch: (url, init) => {
      sent.set(String(url), init ?? {});
      return Promise.resolve(new Response("{}", { status: 200 }));
    },
  };
}

/** The link as the helper opens it here: its bearer recorded, one frame sent down. */
function link(): { readonly net: LinkNet; readonly bearers: string[] } {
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
              setTimeout(() => (listener as (event: { data: unknown }) => void)(
                { data: JSON.stringify({ v: 1, type: "trial" }) }), 50);
            }
          },
        };
        return socket;
      },
    },
  };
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

/** The user's session held open until their runner records; what it recorded. */
async function session(): Promise<Saw | null> {
  rmSync(RECORD, { force: true });
  const socket = await new Promise<ReturnType<typeof createConnection>>((resolve) => {
    const s = createConnection(helperSocket(RUN, USER.uid), () => resolve(s));
  });
  socket.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  for (let waited = 0; waited < 10_000 && recorded() === null; waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  socket.destroy();
  return recorded();
}

/** What the runner recorded, once its record is whole; null before. */
function recorded(): Saw | null {
  try {
    return JSON.parse(readFileSync(RECORD, "utf8")) as Saw;
  } catch {
    return null;
  }
}

type Trial = [string, () => void, string];

const TRIALS: Trial[] = [
  ["the install as written", () => {}, "proven"],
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
];

let held = true;
for (const [name, change, expected] of TRIALS) {
  setUp();
  change();
  const reached = doors();
  const linked = link();
  const helper = new Helper({ root: ROOT, state: STATE, run: RUN,
                              account: (uid) => uid === USER.uid ? USER : null,
                              proof: { ptraceScope: SCOPE }, net: linked.net,
                              fetch: reached.fetch });
  await helper.listen();
  const status = (await ask(USER, "status"))["status"] as
    { install: { state: string } } | undefined;
  await ask(USER, "pair", { device: DEVICE });
  const saw = await session();
  const statusAfter = await ask(USER, "status");
  const other = await ask(OTHER, "status");
  await helper.close();
  const report = reached.sent.get(REPORT);
  const sentReport = report === undefined ? null
    : JSON.parse(Buffer.from(report.body as Uint8Array).toString("utf8")) as
      { install?: string; parent_tier?: string[] };
  const bearer = `Bearer ${DEVICE.device_key}`;
  const ran = {
    install: status?.install.state, runner: saw,
    // What the doors got for the runner: the helper's install state, and a tier only from a
    // proven install, on the key the runner never held; and nothing sent elsewhere.
    reported: sentReport === null ? null
      : { install: sentReport.install, parent_tier: sentReport.parent_tier },
    keyedReport: (report?.headers as Record<string, string> | undefined)?.["authorization"]
      === bearer,
    sentElsewhere: reached.sent.has(ELSEWHERE),
    keyedLink: linked.bearers.length > 0 && linked.bearers.every((each) => each === bearer),
    // Nothing the helper answers holds the key, and another user can't reach this one's.
    keyShown: JSON.stringify(statusAfter).includes(DEVICE.device_key),
    otherRefused: other["error"] === "EACCES",
  };
  const tier = expected === "proven" ? ["claude-code"] : [];
  const ok = ran.install === expected && saw !== null && saw.uid === USER.uid
    && saw.install === expected && !saw.keyed && !saw.pipeShared && saw.report === 200
    && saw.elsewhere === "refused" && saw.frame
    && ran.reported?.install === expected
    && JSON.stringify(ran.reported.parent_tier) === JSON.stringify(tier)
    && ran.keyedReport && !ran.sentElsewhere && ran.keyedLink
    && !ran.keyShown && ran.otherRefused;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
rmSync(BASE, { recursive: true, force: true });
process.exit(held ? 0 : 1);
