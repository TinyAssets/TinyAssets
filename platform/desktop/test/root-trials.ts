/**
 * The protected install's trials as root (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §6, §7), run by `root.mjs` in a mount namespace of their own whose
 * `/mnt` is a fresh tmpfs, so nothing they write is the machine's. The doors and the link are
 * stand-ins, so nothing leaves the machine. Each installs the helper with Claude Code from its
 * lock and serves a user at their socket:
 *
 * - **the built runner** (`out/helped-runner.mjs`), as installed: it answers the link's check
 *   with its real report, which the doors get vouched for and keyed, and a shell it re-execs
 *   can neither read nor write its pipe to the helper; the owner's Sign out of Claude Code,
 *   asked at their socket, is the runner's own, in its own context, its report and its engines'
 *   rows the helper's status;
 * - **a stand-in runner** on the same proven install: of the calls it tries with the key's
 *   stand-in, only the device's own report is sent on, and the key never reaches it; the runs
 *   it says it holds are the helper's status's, and none once the helper stops it; at its
 *   session's close the helper asks it to `stop`, and still relays the call it makes then (its
 *   runs' last posts), keyed, until it exits; one that does not stop is killed past `END_MS`, and
 *   a session opened while it stops gets a runner once it has exited
 *   (`docs/decisions/untangle-2026-11/desktop-quit-settles.md`); each sign-in ask reaches the
 *   asking user's own runner alone, rebuilt of its own fields, and another user's, at their own
 *   socket, reaches none (`device-install-helper-signin.md`);
 * - **each change a process of the user's might make**, in turn: the helper says so, starts no
 *   runner, and makes no call with the key, so nothing speaks for the device.
 *
 * Each install's Node is the pinned release (`install/runtime.ts`), fetched and checked as a
 * desktop with no Node of its own gets it, and each engine is the core's install, its CLI checked
 * as the trial's user on that Node (`docs/decisions/untangle-2026-11/engine-install-one.md`). The
 * install with the stand-in is written once and copied to each trial. It prints one JSON
 * line a trial and exits 0 only when every trial holds.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync, chmodSync, chownSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync,
  readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:https";
import { createConnection } from "node:net";
import { join } from "node:path";

import {
  claimMessage, DEVICE_CLOSE, DEVICE_REPORT_PATH, DEVICE_TOKEN_PATH, helperFingerprint,
  keySigned, LINK_VERSION,
  REPORT_SIGNATURE_HEADER, reportMessage,
} from "../../contract/src/device.ts";
import { presentedKey, secretHash } from "../../contract/src/api-key.ts";
import { keyed } from "../../contract/src/checks.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { heldTokenHash } from "../../contract/src/routing-mac.ts";
import { EGRESS_ORIGIN } from "../../contract/src/egress.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { engineBin, installedAt } from "../../sandbox/runner/core/layout.ts";
import { npmInstalled, served } from "../../sources/src/served.ts";
import { loginAt } from "../../sources/src/signin.ts";
import { Helper, runnerEnv } from "../helper/helper.ts";
import { helperSocket } from "../helper/paths.ts";
import { install } from "../install/install.ts";
import { SYSTEM_PATH } from "../install/env.ts";
import { PROVEN, proveInstall } from "../install/proof.ts";
import {
  RELEASE_BUNDLE, RELEASE_BUNDLE_MAX, RELEASE_JSON, REPOSITORY,
} from "../install/release.ts";
import {
  NODE_RELEASE, nodeSystem, nodeTarball, nodeTarballs, pinnedNodeTarball,
} from "../install/runtime.ts";
import { type Account, installSystem } from "../install/system.ts";
import type { ReleaseSigner } from "../install/verify.ts";
import { END_MS } from "../runner/stop.ts";
import type { LinkNet, LinkSocket } from "../runner/link.ts";
import { KEY_STAND_IN } from "../runner/relay.ts";
import { connectProxy } from "./connect-proxy.ts";
import { attestedBy, madeRelease, verifyRefused } from "./made-release.ts";

const PLATFORM = process.env["TA_PLATFORM"] ?? "";
const BASE = "/mnt/ta-trials";
/** The install with the stand-in runner, and its helper's state, kept to copy to each trial. */
const PRISTINE = "/mnt/ta-pristine";
const ROOT = `${BASE}/tinyassets`;
const STATE = `${BASE}/state`;
const RUN = `${BASE}/run`;
const SCOPE = `${BASE}/ptrace_scope`;
const RECORD = `${BASE}/home/runner-saw.json`;
/** A line a start of the stand-in runner, when it started, so a trial counts and orders them. */
const STARTS = `${BASE}/home/runner-starts`;
/** While this file is there, the stand-in runner does not stop at its `stop`. */
const DEAF = `${BASE}/home/runner-deaf`;
const PROBE = `${BASE}/home/shell-saw.txt`;
/** Each sign-in ask the stand-in runner got, a line each, as it came down its pipe. */
const ASKED = `${BASE}/home/runner-asked`;
const REPORT = `${ORIGIN}${DEVICE_REPORT_PATH}`;
const USER: Account = { uid: 50_002, gid: 50_102, home: `${BASE}/home`, name: "trial" };
const OTHER: Account = { uid: 50_003, gid: 50_103, home: `${BASE}/other`, name: "other" };
// Their accounts, in the namespace's own `/etc` (`root.mjs`): the installer checks each engine's
// CLI as the user it serves, by the account the system gives that user's uid.
appendFileSync("/etc/passwd", [USER, OTHER].map((account) =>
  `${account.name}:x:${account.uid}:${account.gid}::${account.home}:/bin/sh\n`).join(""));
const DEVICE = { device_id: "dev_trial", name: "trial", claimed_at: 1 };
/** What every key of `DEVICE`'s begins with, its secret after it: the helper's own to make. */
const KEY_MARK = presentedKey(DEVICE.device_id, "");
/** A pairing's device code as the doors mint one (`routing-mac.ts`): its shape, no real MAC. */
const CODE = `owner_trial.1700000000.${"s".repeat(43)}.k1.${"m".repeat(43)}`;
const ENGINE = served().get("claude-code")!;
/** The trials' stand-in Sigstore's keys (`sigstore.ts`), and what the release's tools run on. */
const SIGSTORE = "/mnt/ta-sigstore";
const TOOL_ENV = { PATH: process.env["PATH"] ?? SYSTEM_PATH, HOME: "/mnt/root" };
/** A missing path stats as undefined, so a trial reports what it saw, not a throw. */
const NO_THROW = { throwIfNoEntry: false } as const;

/**
 * The pinned Node release, as a desktop with none of its own gets it, fetched and checked: its
 * tarball, which the trials' releases name and serve, and its folder unpacked, the runtime.
 * Root's, in the trials' tmpfs, gone with it.
 */
const NODE_TARBALL = `/mnt/ta-node/${nodeTarball(nodeSystem())}`;
const NODE = await (async () => {
  const bytes = await pinnedNodeTarball();
  mkdirSync("/mnt/ta-node/node", { recursive: true });
  writeFileSync(NODE_TARBALL, bytes);
  const unpacked = spawnSync("tar", ["-xJf", NODE_TARBALL, "-C", "/mnt/ta-node/node",
                                     "--strip-components=1"], { stdio: "inherit" });
  if (unpacked.status !== 0) {
    throw new Error(`${NODE_TARBALL} could not be unpacked`);
  }
  return "/mnt/ta-node/node";
})();

/** The stand-in install's release: a manifest of its own, naming no file, attested. */
function standInRelease(): { json: Uint8Array; bundle: Uint8Array } {
  const dir = "/mnt/ta-stand-in-release";
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, RELEASE_JSON), `${JSON.stringify({
    format: 1, version: 1, files: {},
    node: { version: NODE_RELEASE.version, tarballs: nodeTarballs() } })}\n`);
  attestedBy(PLATFORM, SIGSTORE, dir, TOOL_ENV);
  return { json: readFileSync(join(dir, RELEASE_JSON)),
           bundle: readFileSync(join(dir, RELEASE_BUNDLE)) };
}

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

/** How many runs the stand-in runner says it holds. */
const RUNS_HELD = 2;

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
  /** The fate of the call it made at its `stop`, before its exit; none before one. */
  readonly stopCall?: "sent" | "refused";
}

/**
 * A runner that says it is ready and holds `RUNS_HELD` runs, tries each of `TRIED`, each POST
 * claiming a tampered install and Claude Code's tier, and records what reached it; at its
 * `stop` it sends one more report, as a run's last posts go out at a quit, and exits once that
 * is answered, unless `DEAF` is there. Each start is a line of `STARTS`: its pid, and `alone`
 * when every runner started before it had exited by then, else `beside`. It says its engines
 * (none) once open, and writes each sign-in ask down in `ASKED`, as it came, answering each
 * with a report naming its type.
 */
const FAKE_RUNNER = `import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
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
    saw.keyed ||= line.includes(${JSON.stringify(KEY_MARK)});
    const m = JSON.parse(line);
    if (m.type === "open") {
      const before = existsSync(${JSON.stringify(STARTS)})
        ? readFileSync(${JSON.stringify(STARTS)}, "utf8").split("\\n").filter(Boolean) : [];
      const gone = (pid) => {
        try {
          process.kill(pid, 0);
          return false;
        } catch (error) {
          return error.code === "ESRCH";
        }
      };
      const alone = before.every((line) => gone(Number(line.split(" ")[0])));
      appendFileSync(${JSON.stringify(STARTS)},
                     process.pid + (alone ? " alone" : " beside") + "\\n");
      saw.install = m.install;
      saw.pipeShared = spawnSync("sh", ["-c", "test -e /proc/$$/fd/3"]).status === 0;
      up({ type: "ready" });
      up({ type: "runs", live: ${RUNS_HELD} });
      up({ type: "engines", engines: [] });
      for (const [id, method, url] of tried) {
        up({ type: "fetch", id, url, method,
             headers: { authorization: "Bearer " + ${JSON.stringify(KEY_STAND_IN)} },
             body: method === "GET" ? null
               : Buffer.from(JSON.stringify(claim)).toString("base64"),
             redirect: "follow" });
      }
    } else if (["login", "code", "cancel-login", "logout"].includes(m.type)) {
      appendFileSync(${JSON.stringify(ASKED)}, line + "\\n");
      up({ type: "signin", engine: m.engine ?? null, state: m.type, url: null, code: null,
           accepts_code: false, reason: null });
    } else if (m.type === "stop" && !existsSync(${JSON.stringify(DEAF)})) {
      up({ type: "fetch", id: 0, url: tried[0][2], method: "POST",
           headers: { authorization: "Bearer " + ${JSON.stringify(KEY_STAND_IN)} },
           body: Buffer.from(JSON.stringify(claim)).toString("base64"), redirect: "follow" });
    } else if ((m.type === "head" || m.type === "fail") && m.id === 0) {
      saw.stopCall = m.type === "head" ? "sent" : "refused";
      writeFileSync(${JSON.stringify(RECORD)}, JSON.stringify(saw));
      process.exit(0);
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
async function installed(runner: string): Promise<void> {
  const bundles = `${BASE}/bundles`;
  mkdirSync(bundles);
  writeFileSync(`${bundles}/helper.mjs`, "// the helper, as the trials run it in-process\n");
  // A source others may write, setuid and setgid: the installer takes none of that.
  chmodSync(`${bundles}/helper.mjs`, 0o6775);
  writeFileSync(`${bundles}/helped-runner.mjs`, runner);
  // Under a caller's umask of 077, as `sudo` keeps it: the install sets its own.
  const was = process.umask(0o077);
  try {
    await install({ root: ROOT, state: STATE, user: USER, node: NODE, release: standInRelease(),
                    bundles: { helper: `${bundles}/helper.mjs`,
                               runner: `${bundles}/helped-runner.mjs` },
                    engines: [ENGINE], service: false, signing: null });
  } finally {
    process.umask(was);
  }
  // A link that stays inside, as the engine's `node_modules/.bin` holds: no change.
  symlinkSync("helped-runner.mjs", join(ROOT, "lib", "inside.mjs"));
  rmSync(bundles, { recursive: true });
}

/** A fresh trial folder with the stand-in's install: installed once, then copied. */
async function setUp(): Promise<void> {
  fresh();
  if (!existsSync(PRISTINE)) {
    await installed(FAKE_RUNNER);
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
                    readonly approved: Map<string, string>; readonly slowed: Set<string> } {
  const sent = new Map<string, RequestInit>();
  const polls: Record<string, unknown>[] = [];
  // Each device code the owner approved, with the device id its claim is answered; any other
  // poll is pending. A code in `slowed` has its next poll answered `slow_down`, as the doors
  // answer one too soon.
  const approved = new Map([[CODE, DEVICE.device_id]]);
  const slowed = new Set<string>();
  return {
    sent, polls, approved, slowed,
    fetch: (url, init) => {
      if (String(url).endsWith(DEVICE_TOKEN_PATH)) {
        const poll = JSON.parse(String(init?.body)) as Record<string, unknown>;
        polls.push(poll);
        if (slowed.delete(String(poll["device_code"]))) {
          return Promise.resolve(Response.json({ error: "slow_down" }, { status: 400 }));
        }
        const id = approved.get(String(poll["device_code"]));
        return Promise.resolve(id === undefined
          ? Response.json({ error: "authorization_pending" }, { status: 400 })
          : Response.json({ device_id: id, name: DEVICE.name }));
      }
      sent.set(String(url), init ?? {});
      return Promise.resolve(new Response("{}", { status: 200 }));
    },
  };
}

/**
 * The user's pairing claimed by their helper (`claim`), the doors answering at once; the
 * helper's own key, and whether its poll carried a proof that key made over the pairing's
 * code hash and the hash of the key secret it made, and only those.
 */
async function claimed(reached: ReturnType<typeof doors>): Promise<{ key: string;
                                                                    proved: boolean }> {
  const answer = await ask(USER, "claim", { device_code: CODE, interval: 1 });
  const key = ((await ask(USER, "status"))["status"] as { helper_key: string }).helper_key;
  const poll = reached.polls.at(-1);
  const proved = answer["ok"] === true && keyed(poll, ["device_code", "proof", "secret_hash"])
    && poll["device_code"] === CODE
    && await keySigned(key, claimMessage(heldTokenHash(CODE)!, String(poll["secret_hash"])),
                       String(poll["proof"]));
  return { key, proved };
}

/**
 * Whether `header` bears the key the helper's last claim of `code` made: `DEVICE`'s id, with
 * the secret whose hash that claim's polls carried.
 */
function bears(header: string | undefined, reached: ReturnType<typeof doors>, code = CODE):
    boolean {
  const poll = reached.polls.findLast((each) => each["device_code"] === code);
  const prefix = `Bearer ${KEY_MARK}`;
  return header?.startsWith(prefix) === true && poll !== undefined
    && secretHash(header.slice(prefix.length)) === poll["secret_hash"];
}

/** Whether the report the doors got carries the helper key `key`'s signature over its bytes. */
async function reportSignedBy(key: string, init: RequestInit | undefined, epoch: number):
    Promise<boolean> {
  if (init === undefined) {
    return false;
  }
  const text = Buffer.from(init.body as Uint8Array).toString("utf8");
  const signature = (init.headers as Record<string, string>)[REPORT_SIGNATURE_HEADER] ?? "";
  return keySigned(key, reportMessage(DEVICE.device_id, epoch, sha256Hex(text)), signature);
}

/**
 * The link as the helper opens it here: its bearer recorded, `frames` sent down, then, where
 * `closed` names one, closed as the owner's object closes it (`DEVICE_CLOSE`), if it is the
 * key it was first opened with: a key paired again keeps its link.
 */
function link(frames: readonly object[], closed?: readonly [number, string]):
    { readonly net: LinkNet; readonly bearers: string[] } {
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
            } else if (type === "close" && closed !== undefined
                       && headers["Authorization"] === bearers[0]) {
              setTimeout(() => (listener as (event: { code: number; reason: string }) => void)(
                { code: closed[0], reason: closed[1] }), 500);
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
 * One request to the helper by a process of `as`'s own, at `at`'s socket, answered; or the error
 * connecting. Asynchronous, since the helper answers in this process.
 */
async function ask(as: Account, op: string, extra: Record<string, unknown> = {},
                   at: Account = USER): Promise<Record<string, unknown>> {
  const script = `const s = require("node:net").createConnection(${JSON.stringify(
    helperSocket(RUN, at.uid))}, () => s.write(JSON.stringify(${JSON.stringify(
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

/**
 * The user's session held open until `done` holds, or 90 s pass: a liveness bound, past the
 * built runner's sign-out of a real CLI.
 */
async function session(done: () => boolean): Promise<void> {
  const socket = await new Promise<ReturnType<typeof createConnection>>((resolve) => {
    const s = createConnection(helperSocket(RUN, USER.uid), () => resolve(s));
  });
  socket.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  await until(done, 90_000);
  socket.destroy();
}

/**
 * The helper's record of a runner it killed past its bound (`helper.ts` `#start`): the signal
 * is the record, never the ms it says, a clock's; that its `#stop` sends SIGKILL only once
 * `END_MS` has passed is `runner/helper-stop.test.ts`'s, on the fake clock.
 */
const KILLED = new RegExp(`user ${USER.uid}'s runner stopped \\d+ ms after it was asked ` +
                          "\\(SIGKILL\\)");

/** The helper's record of a runner that exited by itself once it was asked to stop. */
const STOPPED = new RegExp(`user ${USER.uid}'s runner stopped \\d+ ms after it was asked ` +
                           "\\(exit 0\\)");

/** The helper's record of a wait its claim of `USER`'s pairing chose (`devicePoll`). */
const POLL_WAIT = new RegExp(`^user ${USER.uid}'s pairing polls the doors in (\\d+) s$`);

/** The waits a pairing's poll said (`devicePoll`), in seconds, from `lines` in order. */
function pollWaits(lines: readonly string[]): number[] {
  return lines.flatMap((line) => {
    const wait = POLL_WAIT.exec(line);
    return wait === null ? [] : [Number(wait[1])];
  });
}

/** The `n`th runner start's record (`FAKE_RUNNER`): `alone` or `beside`; null before it. */
function startOf(n: number): string | null {
  const line = existsSync(STARTS)
    ? readFileSync(STARTS, "utf8").split("\n").filter(Boolean)[n] : undefined;
  return line?.split(" ")[1] ?? null;
}

/**
 * What this process logs from here on (the helper runs in it), in order, until `stop`, which
 * gives back `console.log` and the lines.
 */
function recorded(): { stop: () => string[] } {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
    log(...args);
  };
  return { stop: () => {
    console.log = log;
    return lines;
  } };
}

/** `check`'s answer once it holds, or at `bound` ms, a liveness bound, read every 100 ms. */
async function until<T>(check: () => T, bound: number): Promise<T> {
  for (let waited = 0; waited < bound && !check(); waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return check();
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

/**
 * `helper` closed, each runner it holds stopped: true once it is; false past `END_MS` and a
 * margin, a liveness bound, so a helper that lost track of a runner ends its trial, its record
 * shown, rather than hanging the run.
 */
async function closed(helper: Helper): Promise<boolean> {
  let bound: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    bound = setTimeout(resolve, END_MS + 10_000, false);
  });
  try {
    return await Promise.race([helper.close().then(() => true as const), late]);
  } finally {
    clearTimeout(bound);
  }
}

/** What every trial holds: the key in no answer, another user refused, and `helper` closed. */
async function served_(helper: Helper):
    Promise<{ keyShown: boolean; otherRefused: boolean; closed: boolean }> {
  const status = await ask(USER, "status");
  const other = await ask(OTHER, "status");
  return { keyShown: JSON.stringify(status).includes(KEY_MARK),
           otherRefused: other["error"] === "EACCES", closed: await closed(helper) };
}

let held = true;
function said(trial: string, ok: boolean, ran: unknown): void {
  held &&= ok;
  console.log(JSON.stringify({ trial, ok, ran }));
}

// The install written under a caller's umask of 077 (`installed`): every folder 0755 and every
// file 0644 or 0755, so the user's runner can run what root wrote.
{
  await setUp();
  const odd: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const st = lstatSync(path, NO_THROW);
      const mode = st === undefined ? "gone" : (st.mode & 0o7777).toString(8);
      if (st?.isDirectory()) {
        walk(path);
      }
      if (st !== undefined && !st.isSymbolicLink()
          && !(st.isDirectory() ? ["755"] : ["755", "644"]).includes(mode)) {
        odd.push(`${path.slice(ROOT.length + 1)} ${mode}`);
      }
    }
  })(ROOT);
  said("the install, written under a caller's umask of 077, is every folder 0755 and every " +
       "file 0644 or 0755", odd.length === 0, { odd: odd.slice(0, 10) });
}

// The built runner, as installed: its real report, and its pipe out of a shell's reach.
{
  fresh();
  await installed(readFileSync(join(PLATFORM, "desktop", "out", "helped-runner.mjs"), "utf8") +
                  SHELL_PROBE);
  const reached = doors();
  const linked = link([{ v: LINK_VERSION, type: "attached", ping: "ping", ping_s: 30 },
                       { v: LINK_VERSION, type: "signin-check", epoch: 7 }]);
  const helper = helperOn(reached, linked);
  await helper.listen();
  // Its claim's first poll answered `slow_down`: its next waits 5 s more (RFC 8628 §3.5), as
  // the helper's own record of each wait says.
  reached.slowed.add(CODE);
  const claiming = recorded();
  const identity = await claimed(reached);
  const claimWaits = pollWaits(claiming.stop());
  const shownStatus = (await ask(USER, "status"))["status"] as { fingerprint: string };
  // The owner's runs at once, held to its range by the helper, handed to the runner it opens.
  const runsAtOnce = [await ask(USER, "capacity", { capacity: 0 }),
                      await ask(USER, "capacity", { capacity: 3 })];
  // The owner's Sign out of Claude Code, asked at their socket once their runner says its
  // engines: the runner's own sign-out (`claude auth logout`, then its status check), in its own
  // context, which signs in to nothing; its end and its rows as the helper's status says them.
  const signins = () => helper.status(USER.uid);
  type SignedOut = { answer: Record<string, unknown>; signin: unknown; engines: unknown };
  let signedOut: SignedOut | null = null;
  void (async () => {
    await until(() => signins().engines !== null, 20_000);
    const answer = await ask(USER, "logout", { engine: ENGINE.id });
    const ended = await until(() => ["signed_out", "failed"].includes(
      String(signins().signin?.state)), 60_000);
    signedOut = { answer, signin: ended ? signins().signin : null,
                  engines: signins().engines };
  })();
  await session(() => reached.sent.has(REPORT) && existsSync(PROBE) && signedOut !== null);
  const checks = await served_(helper);
  const report = sentBody(reached.sent.get(REPORT));
  const ran = {
    // The pairing claimed by the helper's proof, and its report signed by the same key, whose
    // private half is root's alone.
    proved: identity.proved,
    identityPrivate: ((file) => file !== undefined && file.uid === 0 && (file.mode & 0o077) === 0)(
      statSync(`${STATE}/identity.pem`, NO_THROW)),
    // Its fingerprint, as its status says it, in a root-owned file anyone can read.
    fingerprint: ((status) => {
      const file = statSync(`${STATE}/helper.fingerprint`, NO_THROW);
      const state = statSync(STATE, NO_THROW);
      return file !== undefined && file.uid === 0 && (file.mode & 0o777) === 0o644
        && state !== undefined && (state.mode & 0o777) === 0o755
        && readFileSync(`${STATE}/helper.fingerprint`, "utf8") === `${status.fingerprint}\n`
        && status.fingerprint === helperFingerprint(identity.key);
    })(shownStatus),
    signedReport: await reportSignedBy(identity.key, reached.sent.get(REPORT), 7),
    report: report === null ? null : { epoch: report["epoch"], install: report["install"],
                                       installed: report["installed"],
                                       capacity: report["capacity"] },
    runsAtOnce,
    keyedReport: bears((reached.sent.get(REPORT)?.headers as Record<string, string> |
      undefined)?.["authorization"], reached),
    keyedLink: linked.bearers.length > 0
      && linked.bearers.every((each) => bears(each, reached)),
    shell: existsSync(PROBE) ? readFileSync(PROBE, "utf8").trim().split("\n") : null,
    claimWaits, claimPolls: reached.polls.length,
    signedOut: signedOut as SignedOut | null,
    ...checks,
  };
  const claudeRow = ((ran.signedOut?.engines ?? []) as { engine: string }[])
    .find((row) => row.engine === ENGINE.id);
  said("the built runner, as installed", report?.["epoch"] === 7
    && ran.signedOut?.answer["ok"] === true
    && JSON.stringify(ran.signedOut.signin) === JSON.stringify({
      engine: ENGINE.id, state: "signed_out", url: null, code: null,
      accepts_code: loginAt(ENGINE.cli.login!, "device").accepts_code === true, reason: null })
    && JSON.stringify(claudeRow) === JSON.stringify({
      engine: ENGINE.id, name: ENGINE.display_name, version: ENGINE.cli.install.version,
      signed_in: false, state: "installed" })
    && JSON.stringify(claimWaits) === "[1,6]" && ran.claimPolls === 2
    && report["install"] === "proven"
    && JSON.stringify(report["installed"]) === JSON.stringify([ENGINE.id])
    && report["capacity"] === 3 && runsAtOnce[0]!["ok"] === false && runsAtOnce[1]!["ok"] === true
    && ran.keyedReport && ran.keyedLink && ran.proved && ran.signedReport && ran.identityPrivate
    && ran.fingerprint
    && JSON.stringify(ran.shell) === JSON.stringify(["gone", "refused", "unread"])
    && !ran.keyShown && ran.otherRefused && ran.closed, ran);
}

// A stand-in runner on the proven install: only the device's own report goes on.
{
  await setUp();
  const reached = doors();
  const linked = link([]);
  const helper = helperOn(reached, linked);
  await helper.listen();
  const identity = await claimed(reached);
  rmSync(RECORD, { force: true });
  // The runs it holds as the helper says them, read once it has said all it says.
  let held: number | null = null;
  const heard = recorded();
  await session(() => {
    if (readJson(RECORD) === null) {
      return false;
    }
    held = helper.status(USER.uid).runs;
    return true;
  });
  // Its session closed, the helper stops it, and holds no count of its.
  await until(() => !helper.status(USER.uid).runner, 10_000);
  // Its own exit at its stop, never a SIGKILL, as the helper records it.
  const stopped = heard.stop().find((line) => STOPPED.test(line) || KILLED.test(line)) ?? null;
  const runsAfter = helper.status(USER.uid).runs;
  const saw = readJson<Saw>(RECORD);
  const checks = await served_(helper);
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
    runs: { held, after: runsAfter },
    // Its call at its `stop` sent on, keyed, before its exit, which was its own.
    stopCall: saw?.stopCall, stopped,
    keyedLast: bears((reached.sent.get(REPORT)?.headers as Record<string, string> |
      undefined)?.["authorization"], reached),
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
    && held === RUNS_HELD && runsAfter === 0
    && ran.stopCall === "sent" && ran.keyedLast && STOPPED.test(ran.stopped ?? "")
    && !ran.keyShown && ran.otherRefused && ran.closed, ran);
}

// The owner's sign-in asks, at their socket: each reaches their own runner alone, rebuilt of
// its own fields, its report the helper's status; one naming no engine this computer knows is
// refused there; another user's, at their own socket, reaches no runner; and once the runner
// stops, the status says no engine and no sign-in.
{
  setUp();
  mkdirSync(`${STATE}/users/${OTHER.uid}`, { mode: 0o700 });
  rmSync(ASKED, { force: true });
  const reached = doors();
  const linked = link([]);
  const helper = new Helper({ root: ROOT, state: STATE, run: RUN,
                              account: (uid) => [USER, OTHER].find((each) => each.uid === uid)
                                ?? null,
                              proof: { ptraceScope: SCOPE }, net: linked.net,
                              fetch: reached.fetch });
  await helper.listen();
  await claimed(reached);
  const status = () => helper.status(USER.uid);
  let answers: Record<string, unknown>[] | null = null;
  void (async () => {
    await until(() => status().engines !== null, 10_000);
    const mine = [
      await ask(USER, "login", { engine: ENGINE.id, uid: OTHER.uid, argv: ["sh"] }),
      await ask(USER, "code", { engine: ENGINE.id, code: "a-test-code" }),
      await ask(USER, "cancel-login"),
      await ask(USER, "logout", { engine: "codex" }),
      await ask(USER, "login", { engine: "no-such-engine" }),
    ];
    const others = await ask(OTHER, "login", { engine: ENGINE.id }, OTHER);
    await until(() => String(status().signin?.state) === "logout", 10_000);
    answers = [...mine, others];
  })();
  let shown: unknown = null;
  await session(() => {
    shown = status().signin;
    return answers !== null;
  });
  const stopped = await until(() => !status().runner, 10_000);
  const after = { engines: status().engines, signin: status().signin };
  const asked = existsSync(ASKED)
    ? readFileSync(ASKED, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : null;
  const checks = await served_(helper);
  const ran = { answers: (answers as Record<string, unknown>[] | null)
    ?.map(({ ok, said: why }) => ({ ok, said: why })), asked, shown, stopped, after, ...checks };
  const refused = (why: string) => JSON.stringify({ ok: false, said: why });
  said("each sign-in ask reaches the asking user's own runner alone", JSON.stringify(ran.answers)
    === JSON.stringify([...Array(4).fill({ ok: true }),
                        JSON.parse(refused("a sign-in's ask names an engine this computer " +
                                           "knows, and a code is text")),
                        JSON.parse(refused("no runner of yours runs here now"))])
    && JSON.stringify(asked) === JSON.stringify([
      { type: "login", engine: ENGINE.id },
      { type: "code", engine: ENGINE.id, code: "a-test-code" },
      { type: "cancel-login" },
      { type: "logout", engine: "codex" }])
    && JSON.stringify(shown) === JSON.stringify({ engine: "codex", state: "logout", url: null,
                                                  code: null, accepts_code: false,
                                                  reason: null })
    && stopped && after.engines === null && after.signin === null
    && !ran.keyShown && ran.otherRefused && ran.closed, ran);
}

// A stand-in runner that does not stop at its `stop`: killed past `END_MS`, its link closed;
// a session opened while it stops gets a runner once it has exited.
{
  await setUp();
  writeFileSync(DEAF, "");
  rmSync(STARTS, { force: true });
  const reached = doors();
  const linked = link([]);
  const helper = helperOn(reached, linked);
  await helper.listen();
  await claimed(reached);
  rmSync(RECORD, { force: true });
  const heard = recorded();
  await session(() => readJson(RECORD) !== null);
  // The app opened again while it stops: its `run` is answered, and waits on that exit.
  const again = await new Promise<ReturnType<typeof createConnection>>((resolve) => {
    const s = createConnection(helperSocket(RUN, USER.uid), () => resolve(s));
  });
  again.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  const lines = () => existsSync(STARTS) ? readFileSync(STARTS, "utf8").split("\n").length - 1
    : 0;
  await until(() => lines() >= 2, END_MS + 10_000);
  const second = startOf(1);
  const starts = lines();
  const runner = helper.status(USER.uid).runner;
  rmSync(DEAF, { force: true });
  again.destroy();
  await until(() => !helper.status(USER.uid).runner, 10_000);
  const checks = await served_(helper);
  const killed = heard.stop().find((line) => KILLED.test(line));
  // The deaf runner ends only at its SIGKILL, so the next one found it gone: started after it.
  const ran = { starts, runner, killed: killed ?? null, second, ...checks };
  said("a runner that does not stop, killed past its bound, and a session opened meanwhile",
       starts === 2 && runner && killed !== undefined && second === "alone"
       && !ran.keyShown && ran.otherRefused && ran.closed, ran);
}

// A revoked key ends its runner, runs held and all, within its bound, whatever the runner does
// (this stand-in holds two runs and does not stop at its `stop`, as a runner whose posts wait
// on a link that never comes back would not), and starts none again while the session is open.
{
  await setUp();
  writeFileSync(DEAF, "");
  rmSync(STARTS, { force: true });
  const reached = doors();
  const linked = link([{ v: LINK_VERSION, type: "attached", ping: "ping", ping_s: 30 }],
                      DEVICE_CLOSE.revoked);
  const helper = helperOn(reached, linked);
  await helper.listen();
  await claimed(reached);
  const heard = recorded();
  const socket = await new Promise<ReturnType<typeof createConnection>>((resolve) => {
    const s = createConnection(helperSocket(RUN, USER.uid), () => resolve(s));
  });
  socket.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  const status = () => helper.status(USER.uid);
  const linkKind = () => (status().link as { kind?: string } | null)?.kind ?? null;
  let held = 0;
  for (let waited = 0; waited < 10_000 && linkKind() !== "revoked"; waited += 100) {
    held = Math.max(held, status().runs);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const link_ = linkKind();
  await until(() => !status().runner, END_MS + 5_000);
  // The helper starts a runner again in the same turn as the exit it sees (`#start` at the
  // `exit`), so a runner gone at this poll, the session still open, was started by nothing.
  const runner = status().runner;
  const starts = existsSync(STARTS) ? readFileSync(STARTS, "utf8").split("\n").length - 1 : 0;
  rmSync(DEAF, { force: true });
  socket.destroy();
  const checks = await served_(helper);
  const killed = heard.stop().find((line) => KILLED.test(line)) ?? null;
  const ran = { held, link: link_, runner, starts, killed, ...checks };
  said("a revoked key ends its runner, its runs held, within its bound, and starts none again",
       held === RUNS_HELD && link_ === "revoked" && !runner && starts === 1
       && killed !== null && !ran.keyShown && ran.otherRefused && ran.closed, ran);
}

// A pairing claimed again while a revoked key's runner stops: the claim is answered paired at
// once, and the new key's runner starts at that runner's exit (killed past its bound), its link
// the new key's, as a session opened meanwhile gets one.
{
  await setUp();
  writeFileSync(DEAF, "");
  rmSync(STARTS, { force: true });
  const reached = doors();
  const again = `owner_trial.1700000000.${"p".repeat(43)}.k1.${"m".repeat(43)}`;
  reached.approved.set(again, DEVICE.device_id);
  const linked = link([{ v: LINK_VERSION, type: "attached", ping: "ping", ping_s: 30 }],
                      DEVICE_CLOSE.revoked);
  const helper = helperOn(reached, linked);
  await helper.listen();
  await claimed(reached);
  const heard = recorded();
  const socket = await new Promise<ReturnType<typeof createConnection>>((resolve) => {
    const s = createConnection(helperSocket(RUN, USER.uid), () => resolve(s));
  });
  socket.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  const status = () => helper.status(USER.uid);
  const linkKind = () => (status().link as { kind?: string } | null)?.kind ?? null;
  await until(() => linkKind() === "revoked", 10_000);
  const claim = await ask(USER, "claim", { device_code: again, interval: 1 });
  // The old runner, deaf to its stop, still stopping as the claim is answered.
  const stoppingAtClaim = status().runner && !heard.stop().some((line) => KILLED.test(line));
  const after = recorded();
  const lines = () => existsSync(STARTS) ? readFileSync(STARTS, "utf8").split("\n").length - 1
    : 0;
  await until(() => lines() >= 2, END_MS + 10_000);
  const second = startOf(1);
  const starts = lines();
  const runner = status().runner;
  await until(() => linked.bearers.length >= 2, 5_000);
  rmSync(DEAF, { force: true });
  socket.destroy();
  await until(() => !status().runner, 10_000);
  const checks = await served_(helper);
  const killed = after.stop().find((line) => KILLED.test(line));
  const ran = { claim: claim["ok"], stoppingAtClaim, starts, runner, killed: killed ?? null,
                second, newLink: bears(linked.bearers.at(-1), reached, again)
                  && !bears(linked.bearers.at(-1), reached), ...checks };
  said("a pairing claimed again while a revoked key's runner stops starts the new key's at its " +
       "exit", claim["ok"] === true && stoppingAtClaim && starts === 2 && runner
       && killed !== undefined && second === "alone" && ran.newLink
       && !ran.keyShown && ran.otherRefused && ran.closed, ran);
}

// The fresh-download installer, from releases made as the release workflow makes them, attested
// by the stand-in Sigstore (`made-release.ts`), served here, as a desktop fetches one, and run
// under sudo as `sudo -E` hands it a caller's environment: a `NODE_OPTIONS` import, a
// `TAR_OPTIONS` checkpoint command, an `XZ_DEFAULTS` that would fail the unpack and the user's
// own `TMPDIR`. Every command it runs runs clean, so none of that runs, and it fetches only
// under root's own state. It runs under the caller's umask of 077, as sudo keeps it, and its
// fetches of the engines go out by the network's proxy (`HTTPS_PROXY`), as a desktop's must.
// - A release one of whose files was changed after it was attested installs nothing.
// - An installer sent longer than its size, in chunks and saying no length, installs nothing:
//   the file size limit alone, as with a curl older than 8.4.0, stops it within a block past
//   its size.
// - Release 1, attested by another workflow, on another branch, in another repository (by its
//   id), by another issuer, on a self-hosted runner, for a `push`, with this workflow called by
//   another, or building another ref than its SAN's, installs nothing; nor does it with its `release.json` changed
//   after it was attested, or its attestation past its most. The release workflow's own
//   verifying step refuses the first as the installer does, and passes the release as made.
// - Release 1, attested by the release workflow, installs, every engine by the core's install,
//   each fetched by the proxy, root's after and run by the user as their runner runs it;
//   release 2 installs over it; then release 1's installer, older, is refused.
{
  fresh();
  const releases = "/mnt/ta-release";
  rmSync(releases, { recursive: true, force: true });
  mkdirSync(`${releases}/node`, { recursive: true });
  copied(NODE_TARBALL, `${releases}/node/${nodeTarball(nodeSystem())}`);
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
  /** Release `version` made into `name` as the workflow makes it, served at `name`. */
  const release = (name: string, version: number) => madeRelease({
    platform: PLATFORM, keys: SIGSTORE, version, out: `${releases}/${name}`,
    base: `${origin}/${name}`, nodeBase: `${origin}/node`, env: TOOL_ENV });
  const theirs = `${USER.home}/tmp`;
  mkdirSync(theirs, { mode: 0o777 });
  chownSync(theirs, USER.uid, USER.gid);
  const ran = { node: "/mnt/ta-ran-node-options", tar: "/mnt/ta-ran-tar-options" };
  writeFileSync("/mnt/ta-evil.mjs", `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(ran.node)}, "ran as root");
`);
  // The network's way out, by a proxy that keeps each tunnel's target (`connect-proxy.ts`).
  const proxy = await connectProxy();
  const { tunnels } = proxy;
  const carriedEnv = { ...process.env, NODE_OPTIONS: "--import=/mnt/ta-evil.mjs",
                       HTTPS_PROXY: proxy.url, https_proxy: proxy.url,
                       TAR_OPTIONS: `--checkpoint=1 --checkpoint-action=exec=touch ${ran.tar}`,
                       XZ_DEFAULTS: "--memlimit=1", TMPDIR: theirs, SUDO_UID: String(USER.uid),
                       NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1",
                       NODE_EXTRA_CA_CERTS: `${tls}/bundle.pem`,
                       SSL_CERT_FILE: `${tls}/bundle.pem` };
  /**
   * `name`'s fresh-download installer, run as root as `sudo -E` would, under a caller's umask
   * of 077: by `spawn`, so this process's release server and proxy answer it meanwhile.
   */
  const installed = (name: string) => new Promise<{ status: number | null; said: string | null;
                                                    out: string }>((resolve) => {
    const child = spawn("/bin/sh", ["-c", 'umask 077 && exec /bin/sh "$@"', "sh",
                                    `${releases}/${name}/tinyassets-install`, "--no-unit"],
                        { env: carriedEnv, stdio: ["ignore", "pipe", "pipe"] });
    let [stdout, stderr] = ["", ""];
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += String(chunk);
    });
    child.once("close", (status) => resolve({
      status, said: status === 0 ? null : stderr.trim().slice(-1000), out: stdout }));
  });
  const root = installSystem().root;
  const version = () => existsSync(join(root, RELEASE_JSON))
    ? (JSON.parse(readFileSync(join(root, RELEASE_JSON), "utf8")) as { version: number }).version
    : null;
  try {
    release("changed", 1);
    // One byte changed after its attestation, its size kept: refused by its digest.
    const helperFile = `${releases}/changed/helper.mjs`;
    const bytes = readFileSync(helperFile);
    const lead = bytes[0];
    if (lead === undefined) {
      throw new Error(`${helperFile} is empty: the release's helper was not built`);
    }
    bytes[0] = lead ^ 1;
    writeFileSync(helperFile, bytes);
    const changed = { ...await installed("changed"), installed: existsSync(root) };
    said("a release one of whose files changed after its attestation installs nothing",
         changed.status !== 0 && /helper\.mjs is not the file release 1 names/.test(
           changed.said ?? "") && !changed.installed, changed);

    release("long", 1);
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

    release("r1", 1);
    const r1 = `${releases}/r1`;
    const attestation = readFileSync(join(r1, RELEASE_BUNDLE));
    const manifest = readFileSync(join(r1, RELEASE_JSON));
    /** Release 1's installer, run with `swap` done to its files first, and undone after. */
    const refused = async (swap: () => void) => {
      swap();
      try {
        return { ...await installed("r1"), installed: existsSync(root) };
      } finally {
        writeFileSync(join(r1, RELEASE_BUNDLE), attestation);
        writeFileSync(join(r1, RELEASE_JSON), manifest);
      }
    };
    /** Release 1's files, attested by a signer whose `field` is `value`. */
    const signedBy = (signer: Partial<ReleaseSigner>) => () => {
      const other = `${releases}/other`;
      rmSync(other, { recursive: true, force: true });
      cpSync(r1, other, { recursive: true });
      attestedBy(PLATFORM, SIGSTORE, other, TOOL_ENV, signer);
      copied(join(other, RELEASE_BUNDLE), join(r1, RELEASE_BUNDLE));
    };
    /** A workflow of the repository's, at `ref`, as a certificate names it. */
    const at = (workflow: string, ref = "refs/heads/main") =>
      `${REPOSITORY}/.github/workflows/${workflow}@${ref}`;
    const feature = "refs/heads/feature";
    const others: Record<string, Partial<ReleaseSigner>> = {
      workflow: { san: at("tests.yml"), config: at("tests.yml") },
      branch: { san: at("platform-desktop-release.yml", feature),
                config: at("platform-desktop-release.yml", feature), ref: feature },
      // This workflow, at `main`, called by another, or building another ref.
      caller: { config: at("tests.yml") },
      source: { ref: feature },
      repository: { repositoryId: "1" },
      issuer: { issuer: "https://issuer.example" },
      runner: { runner: "self-hosted" },
      trigger: { trigger: "push" },
    };
    const byOthers: Record<string, unknown> = {};
    for (const [what, signer] of Object.entries(others)) {
      const run = await refused(signedBy(signer));
      byOthers[what] = run.status !== 0 && !run.installed
        && /is not attested by \.github\/workflows\/platform-desktop-release\.yml on main/
          .test(run.said ?? "") || run;
    }
    signedBy(others["workflow"]!)();
    const gate = verifyRefused({ platform: PLATFORM, keys: SIGSTORE, version: 1, out: r1,
                                 env: TOOL_ENV });
    writeFileSync(join(r1, RELEASE_BUNDLE), attestation);
    said("a release attested by another workflow, branch, repository, issuer, runner, " +
         "trigger, calling workflow or ref built installs nothing, and the release " +
         "workflow's own verifying step refuses it",
         Object.values(byOthers).every((each) => each === true)
         && /is not attested by .* so this release is not published/.test(gate ?? ""),
         { byOthers, gate });

    const tampered = await refused(() => {
      // A digest the manifest gives one file, changed after its attestation, its size kept.
      const text = manifest.toString("utf8");
      const at = text.indexOf("\"sha256\": \"") + "\"sha256\": \"".length;
      writeFileSync(join(r1, RELEASE_JSON),
                    `${text.slice(0, at)}${text[at] === "0" ? "1" : "0"}${text.slice(at + 1)}`);
    });
    const oversized = await refused(() => {
      writeFileSync(join(r1, RELEASE_BUNDLE), Buffer.concat([
        attestation, Buffer.alloc(RELEASE_BUNDLE_MAX + 1 - attestation.length, 0x20)]));
    });
    said("a release whose manifest changed after its attestation, or whose attestation is " +
         "past its most, installs nothing",
         tampered.status !== 0 && !tampered.installed
         && /is not attested by .*: it names other bytes/.test(tampered.said ?? "")
         && oversized.status !== 0 && !oversized.installed
         && new RegExp(`${RELEASE_BUNDLE} sent more than the ${RELEASE_BUNDLE_MAX} bytes`)
           .test(oversized.said ?? ""), { tampered, oversized });

    // A cut-short install's check home, its user's, holding a folder only root may empty, as
    // a swap mid-walk could hand root: the next install removes it with that user's rights
    // alone, so it stays, and nothing is installed.
    const home = join(`${root}.next`, "engines", `.${ENGINE.id}.home`);
    mkdirSync(join(home, "roots"), { recursive: true });
    writeFileSync(join(home, "roots", "file"), "");
    chownSync(home, USER.uid, USER.gid);
    const leftOver = { ...await installed("r1"), installed: existsSync(root),
                       kept: existsSync(join(home, "roots", "file")) };
    said("a check home a cut-short install left its user is removed with that user's rights " +
         "alone: what only root may remove stays, and nothing is installed",
         leftOver.status !== 0 && /still holds what it wrote/.test(leftOver.said ?? "")
         && !leftOver.installed && leftOver.kept, leftOver);
    rmSync(`${root}.next`, { recursive: true, force: true });

    const gated = verifyRefused({ platform: PLATFORM, keys: SIGSTORE, version: 1, out: r1,
                                  env: TOOL_ENV });
    const first = await installed("r1");
    const proof = proveInstall(root, { ptraceScope: SCOPE });
    // Each engine: installed, fetched by the proxy, root's, and run by the user on their
    // runner's environment, naming its version.
    const engines = Object.fromEntries([...served().values()].filter(npmInstalled)
      .map((record) => {
        const ran = spawnSync(engineBin(join(root, "engines"), record), ["--version"],
                              { uid: USER.uid, gid: USER.gid, cwd: USER.home, encoding: "utf8",
                                env: runnerEnv(USER, join(root, PROVEN.runtime)) });
        const held = installedAt(join(root, "engines"), record)
          && statSync(join(root, "engines", record.id), NO_THROW)?.uid === 0
          && record.cli.hosts.registry.every((host) => tunnels.includes(`${host}:443`))
          && ran.status === 0 && ran.stdout.includes(record.cli.install.version);
        return [record.id, held || { status: ran.status, said: `${ran.stdout}${ran.stderr}`
          .trim().slice(0, 300), tunnels: [...new Set(tunnels)] }];
      }));
    const result = {
      ...first, gated, install: proof.state, why: proof.why, version: version(),
      attestation: existsSync(join(root, RELEASE_BUNDLE))
        && readFileSync(join(root, RELEASE_BUNDLE)).equals(attestation),
      ranNode: existsSync(ran.node), ranTar: existsSync(ran.tar), inTheirs: readdirSync(theirs),
      fetchLeft: readdirSync("/var/lib/tinyassets").filter((name) => /^(fetch|release)/.test(name)),
      engines,
    };
    said("release 1, attested by the release workflow, passes its verifying step and installs, " +
         "handed a caller's environment and umask, each engine fetched by the proxy, root's, " +
         "and run by the user",
         result.status === 0 && result.gated === null && result.install === "proven"
         && result.attestation && result.version === 1 && !result.ranNode && !result.ranTar
         && result.inTheirs.length === 0 && result.fetchLeft.length === 0
         && Object.values(engines).every((held) => held === true), result);

    release("r2", 2);
    const second = { ...await installed("r2"),
                     install: proveInstall(root, { ptraceScope: SCOPE }).state,
                     version: version() };
    const older = await installed("r1");
    said("release 2 installs over release 1, and then release 1's installer, older, is refused",
         second.status === 0 && second.install === "proven" && second.version === 2
         && older.status !== 0 && /older than release 2/.test(older.said ?? "")
         && version() === 2, { ...second, older: older.said });
  } finally {
    server.close();
    proxy.close();
    // Its room back for the trials after (the namespace's own `/opt`, `/var/lib`).
    rmSync(root, { recursive: true, force: true });
    rmSync("/var/lib/tinyassets", { recursive: true, force: true });
  }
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
  await setUp();
  const reached = doors();
  const helper = helperOn(reached, link([]));
  await helper.listen();
  const code = (mark: string) => `owner_trial.1700000000.${mark.repeat(43)}.k1.${"m".repeat(43)}`;
  const [cancelled, superseded, latest] = [code("a"), code("b"), code("c")];
  const polled = (device: string) => reached.polls.some((poll) => poll["device_code"] === device);
  /** How many polls for `device` came after the `from`th poll. */
  const pollsOf = (device: string, from: number) =>
    reached.polls.slice(from).filter((poll) => poll["device_code"] === device).length;
  const claim = (device: string) => ask(USER, "claim", { device_code: device, interval: 1 });
  /** `answer` if it comes within three of the claim's one-second turns, a liveness bound. */
  const within = (answer: Promise<Record<string, unknown>>) =>
    Promise.race([answer, new Promise<"pending">((resolve) =>
      setTimeout(() => resolve("pending"), 3_000))]);
  // Claimed, polled, cancelled, then approved: it is not polled again, and ends.
  const first = claim(cancelled);
  await until(() => polled(cancelled), 10_000);
  await ask(USER, "cancel");
  const cancelledAt = reached.polls.length;
  reached.approved.set(cancelled, "dev_cancelled");
  const firstAnswer = await within(first);
  // Claimed, polled, then a newer claim takes its place, then approved: the same.
  const second = claim(superseded);
  await until(() => polled(superseded), 10_000);
  const third = claim(latest);
  const supersededAt = reached.polls.length;
  reached.approved.set(superseded, "dev_superseded");
  const secondAnswer = await within(second);
  // The latest polls on, pending, until the owner approves it: polled again after a pending
  // answer, as the doors' record shows, so that answer did not end its claim.
  await until(() => pollsOf(latest, supersededAt) >= 2, 10_000);
  const latestPolledPending = pollsOf(latest, supersededAt);
  reached.approved.set(latest, "dev_latest");
  const thirdAnswer = await within(third);
  const paired = ((await ask(USER, "status"))["status"] as { paired: { device_id: string } })
    .paired;
  const shut = await closed(helper);
  const ran = { first: firstAnswer, second: secondAnswer, latestPolledPending, third: thirdAnswer,
                cancelledPolledAfter: pollsOf(cancelled, cancelledAt),
                supersededPolledAfter: pollsOf(superseded, supersededAt),
                paired: paired?.device_id, closed: shut };
  const ended = (answer: unknown) => answer !== "pending"
    && (answer as Record<string, unknown>)["ok"] === false;
  said("a move cancelled, then asked again: only the latest pairing is claimed",
       ended(firstAnswer) && ended(secondAnswer) && latestPolledPending >= 2
       && thirdAnswer !== "pending" && thirdAnswer["ok"] === true
       && ran.cancelledPolledAfter === 0 && ran.supersededPolledAfter === 0
       && ran.paired === "dev_latest" && ran.closed, ran);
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
  await setUp();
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
  const checks = await served_(helper);
  const ran = {
    install: status?.install.state, started, runner: after?.runner,
    sent: [...reached.sent.keys()], linked: linked.bearers.length, ...checks,
  };
  said(name, ran.install === expected && started["ok"] === false && after?.runner === false
    && ran.sent.length === 0 && ran.linked === 0 && !ran.keyShown && ran.otherRefused && ran.closed,
  { ...ran, expected });
}
rmSync(BASE, { recursive: true, force: true });
process.exit(held ? 0 : 1);
