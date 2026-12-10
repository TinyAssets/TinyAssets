/**
 * The protected install's root trial on macOS (`docs/decisions/untangle-2026-11/
 * device-root-install.md` §14, "Slice 2, as built"), run by `root.mjs` as root on CI's throwaway
 * macOS runner alone: macOS has no mount namespace to keep its writes, so it writes the
 * machine's own paths (the install, the helper's state, its launch daemon, the build account),
 * and `root.mjs` refuses to run it anywhere else.
 *
 * A release made as the release workflow makes one, attested by a stand-in Sigstore
 * (`made-release.ts`), served here over HTTPS, is installed by its fresh-download installer as
 * `sudo` runs it for the runner's user, its launch daemon too. Then:
 *
 * - the install proves, or is `unprotected` for SIP alone where this runner runs with it off,
 *   and every path in it is root's;
 * - its Node is re-signed with the hardened runtime and no `get-task-allow`, and runs, as does
 *   the engine installed from its lock, as the user, on the helped runner's environment;
 * - an engine started by `#!/usr/bin/env node` (Codex) runs on the install's Node on that
 *   environment, never on a `node` planted in `/usr/local/bin`, which Homebrew gives an Intel
 *   Mac's user to write (`device-node.md`);
 * - the helper runs under launchd, its fingerprint in its root-owned file, and answers the user
 *   at their own socket with the same key;
 * - a program the installed runtime starts doesn't hold the pipe the helper hands it at fd 3,
 *   as `runner/helped.ts` checks before it starts: on macOS, by libuv's spawn default
 *   (`POSIX_SPAWN_CLOEXEC_DEFAULT`), not fd 3's own flag;
 * - nothing of the build account's is left running;
 * - an ACL that lets the user write the install, or a mode that lets a group, makes it
 *   `tampered`.
 *
 * It prints one JSON line a trial and exits 0 only when every trial holds.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:https";
import { join, relative } from "node:path";

import { helperFingerprintFile } from "../../contract/src/device.ts";
import { engineBin } from "../../sandbox/runner/core/layout.ts";
import { served } from "../../sources/src/served.ts";
import { runnerEnv } from "../helper/helper.ts";
import { helperSocket } from "../helper/paths.ts";
import { BUILD_USER } from "../install/install.ts";
import { PROVEN, proveInstall } from "../install/proof.ts";
import { nodeSystem, nodeTarball, pinnedNodeTarball } from "../install/runtime.ts";
import { accountOf, DAEMON_LABEL, runtimeOpen, sipHeld, SYSTEMS } from "../install/system.ts";
import { madeRelease } from "./made-release.ts";

const PLATFORM = process.env["TA_PLATFORM"] ?? "";
const UID = Number(process.env["SUDO_UID"]);
const GID = Number(process.env["SUDO_GID"]);
const MAC = SYSTEMS.darwin;
const ROOT = MAC.root;
const RUNTIME = join(ROOT, PROVEN.runtime);
const ENGINE = served().get("claude-code")!;
const WORK = "/private/tmp/ta-macos-trial";

let held = true;
function said(trial: string, ok: boolean, ran: unknown): void {
  held &&= ok;
  console.log(JSON.stringify({ trial, ok, ran }));
}

/** `argv`'s status and output, as root unless `as` names a user. */
function run(argv: readonly string[], as?: { uid: number; gid: number },
             env: Record<string, string> = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }):
    { status: number | null; out: string; err: string } {
  const done = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env, ...as ?? {} });
  return { status: done.status, out: done.stdout ?? "", err: done.stderr ?? "" };
}

if (process.getuid?.() !== 0 || process.platform !== "darwin" || !Number.isInteger(UID)) {
  console.error("the macOS root trial runs as root on a Mac, by root.mjs's sudo");
  process.exit(1);
}
const USER = { uid: UID, gid: GID };
const ACCOUNT = accountOf(MAC, UID);
const HOME = ACCOUNT?.home ?? "";
rmSync(WORK, { recursive: true, force: true });
mkdirSync(`${WORK}/releases/node`, { recursive: true, mode: 0o755 });

// The pinned Node for this Mac, as nodejs.org serves it, served again here for the release.
writeFileSync(`${WORK}/releases/node/${nodeTarball(nodeSystem())}`, await pinnedNodeTarball());

// A certificate of the trial's own for 127.0.0.1, by a config both OpenSSL and LibreSSL read.
writeFileSync(`${WORK}/tls.cnf`, ["[req]", "distinguished_name = dn", "x509_extensions = ext",
                                  "prompt = no", "[dn]", "CN = 127.0.0.1", "[ext]",
                                  "subjectAltName = IP:127.0.0.1",
                                  "basicConstraints = critical,CA:true", ""].join("\n"));
const made = run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                  "-config", `${WORK}/tls.cnf`, "-keyout", `${WORK}/key.pem`,
                  "-out", `${WORK}/cert.pem`]);
if (made.status !== 0) {
  throw new Error(`the trial's certificate could not be made: ${made.err}`);
}
const cert = readFileSync(`${WORK}/cert.pem`, "utf8");
const releases = `${WORK}/releases`;
const server = createServer({ key: readFileSync(`${WORK}/key.pem`), cert }, (request, answer) => {
  const path = join(releases, decodeURIComponent(new URL(request.url!, "http://x").pathname));
  if (path.startsWith(`${releases}/`) && existsSync(path) && statSync(path).isFile()) {
    answer.end(readFileSync(path));
  } else {
    answer.writeHead(404).end();
  }
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `https://127.0.0.1:${(server.address() as { port: number }).port}`;

// Release 1, made as the workflow makes it, attested by the stand-in Sigstore.
madeRelease({ platform: PLATFORM, keys: `${WORK}/sigstore`, version: 1, out: `${releases}/r1`,
              base: `${origin}/r1`, nodeBase: `${origin}/node`,
              env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: WORK } });

// Its fresh-download installer, as `sudo sh tinyassets-install` runs it for this runner's user,
// trusting the trial's certificate as the network's.
const installed = await new Promise<{ status: number | null; out: string; err: string }>(
  (resolve) => {
    const child = spawn("/bin/sh", [`${releases}/r1/tinyassets-install`], {
      env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", SUDO_UID: String(UID),
             SSL_CERT_FILE: `${WORK}/cert.pem`, NODE_EXTRA_CA_CERTS: `${WORK}/cert.pem`,
             NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" },
      stdio: ["ignore", "pipe", "pipe"] });
    let [out, err] = ["", ""];
    child.stdout.on("data", (chunk: Buffer) => {
      out += String(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err += String(chunk);
    });
    child.once("close", (status) => resolve({ status, out, err }));
  });
server.close();
said("the fresh-download installer installs release 1 on macOS", installed.status === 0,
     { status: installed.status, out: installed.out.slice(-600), err: installed.err.slice(-1500) });
if (installed.status !== 0) {
  // Every trial after reads the install: none is there to read.
  process.exit(1);
}

const entry = engineBin(join(ROOT, "engines"), ENGINE);
const hashed = existsSync(entry) ? [relative(ROOT, entry)] : [];
const sip = run(["csrutil", "status"]).out.trim();

// The proof: `proven`, or, where this runner runs with SIP off, `unprotected` for that alone.
{
  const proof = proveInstall(ROOT, { hashed });
  const notRoots = (function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      const st = lstatSync(path);
      return [...st.uid === 0 && st.gid === 0 ? [] : [path],
              ...st.isDirectory() ? walk(path) : []];
    });
  })(ROOT);
  said("the install proves, every path in it root:wheel", (sipHeld(sip)
    ? proof.state === "proven" : proof.state === "unprotected"
      && /System Integrity Protection/.test(proof.why ?? ""))
    && notRoots.length === 0 && hashed.length === 1,
  { proof, sip, notRoots: notRoots.slice(0, 5), hashed });
}

// The runtime: re-signed with the hardened runtime and none of Node's own entitlements, and it
// runs; the engine from its lock runs on it, as the user.
{
  const display = run(["codesign", "--display", "--verbose=1", RUNTIME]);
  const entitlements = run(["codesign", "--display", "--entitlements", "-", "--xml", RUNTIME]);
  const runs = run([RUNTIME, "-e", "console.log(6 * 7)"], USER);
  const engine = run([entry, "--version"], USER, runnerEnv(ACCOUNT!, RUNTIME));
  const open = runtimeOpen(display.err, entitlements.out);
  said("the runtime is hardened and runs, and the engine runs on it", open === null && HOME !== ""
    && runs.out.trim() === "42" && engine.status === 0,
  { open, flags: display.err.match(/flags=\S+/)?.[0], runs: runs.out.trim() || runs.err,
    engine: (engine.out || engine.err).trim().slice(0, 300) });
}

// An engine started by `#!/usr/bin/env node` (Codex), as the user on the helped runner's
// environment: it runs on the install's Node, and a `node` planted in `/usr/local/bin`, which
// marks that it ran, never runs.
{
  const codex = served().get("codex")!;
  const planted = "/usr/local/bin/node";
  const mark = "/private/tmp/ta-planted-node-ran";
  const kept = `${planted}.ta-trial`;
  const had = (() => {
    try {
      lstatSync(planted);
      return true;
    } catch {
      return false;
    }
  })();
  rmSync(mark, { force: true });
  mkdirSync("/usr/local/bin", { recursive: true });
  if (had) {
    renameSync(planted, kept);
  }
  writeFileSync(planted, `#!/bin/sh\ntouch ${mark}\nexit 1\n`, { mode: 0o755 });
  const ran = run([engineBin(join(ROOT, "engines"), codex), "--version"], USER,
                  runnerEnv(ACCOUNT!, RUNTIME));
  const plantedRan = existsSync(mark);
  rmSync(planted, { force: true });
  if (had) {
    renameSync(kept, planted);
  }
  rmSync(mark, { force: true });
  said("an engine started by env's node runs on the install's Node, never a planted one",
       ran.status === 0 && ran.out.includes(codex.cli.install.version) && !plantedRan,
       { status: ran.status, out: (ran.out || ran.err).trim().slice(0, 300), plantedRan,
         path: runnerEnv(ACCOUNT!, RUNTIME)["PATH"] });
}

// The helper under launchd, its key in its root-owned file and at the user's own socket.
{
  const daemon = statSync(MAC.service.file);
  const printed = run(["launchctl", "print", `system/${DAEMON_LABEL}`]);
  const socket = helperSocket(MAC.run, UID);
  for (let waited = 0; waited < 20_000 && !existsSync(socket); waited += 200) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const file = helperFingerprintFile(MAC.os)!;
  const fingerprint = existsSync(file) ? readFileSync(file, "utf8").trim() : null;
  const fileStat = existsSync(file) ? statSync(file) : null;
  const asked = run([process.execPath, "-e", `const s = require("node:net").createConnection(${
    JSON.stringify(socket)}, () => s.write(JSON.stringify({ id: 1, op: "status" }) + "\\n"));
s.on("data", (d) => { process.stdout.write(String(d)); s.destroy(); });
s.on("error", (e) => process.stdout.write(JSON.stringify({ error: e.code })));`], USER);
  const status = (JSON.parse(asked.out.trim().split("\n")[0] || "{}") as
    { status?: { fingerprint?: string; install?: { state?: string } } }).status;
  const ran = {
    daemonFile: { uid: daemon.uid, mode: (daemon.mode & 0o777).toString(8) },
    running: /state = running/.test(printed.out), socket: existsSync(socket)
      ? (({ uid, mode }) => ({ uid, mode: (mode & 0o777).toString(8) }))(statSync(socket))
      : null,
    fingerprint, fileMode: fileStat === null ? null : (fileStat.mode & 0o777).toString(8),
    answered: status?.fingerprint ?? asked.out.slice(0, 200), install: status?.install?.state,
    printedKey: fingerprint !== null && installed.out.includes(fingerprint),
  };
  said("the helper runs under launchd and shows its key where only root writes",
       daemon.uid === 0 && (daemon.mode & 0o022) === 0 && ran.running
       && ran.socket?.uid === UID && ran.socket.mode === "600" && fingerprint !== null
       && fileStat?.uid === 0 && ran.fileMode === "644" && ran.answered === fingerprint
       && ran.printedKey && ran.install === proveInstall(ROOT, { hashed }).state, ran);
}

// A pipe at fd 3, as the helper hands the runner's: no program the runtime starts holds it, or
// the runner won't start. On macOS that is libuv's spawn default, which this shows still holds.
{
  const probe = spawnSync(RUNTIME, ["-e", `const r = require("node:child_process").spawnSync(${
    ""}"/bin/sh", ["-c", "test ! -e /dev/fd/3"]).status; console.log(r === 0 ? "closed" : "held")`],
  { ...USER, encoding: "utf8", env: { PATH: "/usr/bin:/bin" },
    stdio: ["ignore", "pipe", "pipe", "pipe"] });
  said("no program the runtime starts holds the pipe at fd 3", probe.stdout.trim() === "closed",
       { out: probe.stdout.trim(), err: probe.stderr.trim().slice(0, 300) });
}

// Nothing of the build account's left running, each one left named (its pid, age and command),
// read until none is left or `LEFT_MS` passes: a liveness bound only, as the installer's sweep's
// is, since a process ended there is listed until it is reaped.
{
  const LEFT_MS = 10_000;
  const id = run(["id", "-u", BUILD_USER]);
  const listed = () => run(["ps", "-A", "-o", "uid=,pid=,etime=,command="]).out.split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([uid]) => uid !== undefined && uid !== "" && uid === id.out.trim())
    .map(([, pid, age, ...command]) => ({ pid, age, command: command.join(" ").slice(0, 200) }));
  // What was running at the first look, and how long they took to go, said even on a pass.
  const first = listed();
  let left = first;
  let waited = 0;
  for (; waited < LEFT_MS && left.length > 0; waited += 200) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    left = listed();
  }
  said("the build account is a system account of its own, with nothing left running",
       id.status === 0 && Number(id.out) > 0 && Number(id.out) < 500 && left.length === 0,
       { uid: id.out.trim(), left, first, waited });
}

// Each change a process of the user's could make if root let it: the install is `tampered`.
for (const [name, change, undo] of [
  ["an ACL that lets the user write a folder in the install",
   () => run(["chmod", "+a", `user:${run(["id", "-un", String(UID)]).out.trim()} allow ${
     ""}add_file,write`, join(ROOT, "lib")]),
   () => run(["chmod", "-N", join(ROOT, "lib")])],
  ["a folder in the install its group may write",
   () => chmodSync(join(ROOT, "lib"), 0o775), () => chmodSync(join(ROOT, "lib"), 0o755)],
] as const) {
  change();
  const proof = proveInstall(ROOT, { hashed });
  undo();
  said(name, proof.state === "tampered", proof);
}

// The machine's own paths given back, though the runner is thrown away after.
run(["launchctl", "bootout", `system/${DAEMON_LABEL}`]);
for (const path of [MAC.service.file, ROOT, MAC.state, WORK]) {
  rmSync(path, { recursive: true, force: true });
}
process.exit(held ? 0 : 1);
