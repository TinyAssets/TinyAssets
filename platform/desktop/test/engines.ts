// The package check's engines (`engines.mjs`): each engine a computer installs, installed here
// as the app's runner installs it (`installEngine`, `sandbox/runner/core/install.ts`), from
// its record's lock and registry alone, with no package manager and no install script, then
// run as the runner runs it: as this user, on the PATH the packaged app's host gives its runner
// (`runnerPath`), whatever PATH the app was opened with, so each engine that starts by
// `#!/usr/bin/env node` runs on the app's own Node; its `verify_argv` names its pinned version,
// or the install fails. Each lands in a temporary folder of its own, gone when this ends.
//
// Then this computer's confinement, proved as the runner proves it at its start
// (`confinement`, `desktop/runner/confine.ts`): it must hold. Each engine's `verify_argv` and
// login `status_argv` then run kept to the engine's home as the runner keeps them
// (`engineCommand`), and must answer as each does unconfined: the same exit and output. What
// the keychain answers there, and where Claude Code's store write lands, is recorded.
//
// Then each engine whose sign-in a device may make starts it as the runner does (`signIn`,
// `desktop/runner/signin.ts`): its real login, on a terminal of the system's own `script`, in
// a fresh engine home, kept to it, shows a page of its record's device shape (`signinShape`) within
// `SHOWN_MS`, and is cancelled. No sign-in is made: no account, and no code is sent.
//
//   engines.mjs --packaged <dir>
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { runnerAt } from "../app/runner-bundle.ts";
// @ts-expect-error: the build's module is plain JavaScript, typed by its use here
import { PRODUCT } from "../build/mac.mjs";
import { runnerPath } from "../install/env.ts";
import { SYSTEMS } from "../install/system.ts";
import {
  confinement, engineCommand, homeReach, SANDBOX_EXEC, seatbeltProfile,
} from "../runner/confine.ts";
import { deviceLayout, deviceSystem } from "../runner/layout.ts";
import { signIn, type SigninReport, signsInHere } from "../runner/signin.ts";
import { engineHome } from "../runner/signins.ts";
import { engineEnv } from "../../sandbox/runner/core/engine-env.ts";
import { installEngine } from "../../sandbox/runner/core/install.ts";
import { onTerminal } from "../../sandbox/runner/core/login.ts";
import { installedAt } from "../../sandbox/runner/core/layout.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { npmInstalled, served, signsIn } from "../../sources/src/served.ts";
// @ts-expect-error: the probes' shared module is plain JavaScript, typed by its use here
import { temporaryFolder } from "../../sources/test/temporary.mjs";

/** How long a login may take to show its page: its CLI's start on a cold disk, with room. */
const SHOWN_MS = 90_000;
/** How long a cancelled sign-in may take to end, every process of it. */
const ENDED_MS = 30_000;

const at = process.argv.indexOf("--packaged");
if (at < 0 || process.argv[at + 1] === undefined) {
  console.error("usage: engines.mjs --packaged <dir>");
  process.exit(2);
}
const app = join(resolve(process.argv[at + 1]!), `${PRODUCT}.app`);
const node = runnerAt(join(app, "Contents", "Resources", "app.asar")).node;
// As the app's host sets it for its runner, whose sign-ins inherit it.
process.env["PATH"] = runnerPath(node);
console.log(`on the app's Node, ${node}`);

const layout = deviceLayout(join(temporaryFolder("ta-engines-"), "data"), node);
const failed: string[] = [];
for (const record of [...served().values()].filter(npmInstalled)) {
  const started = Date.now();
  try {
    await installEngine({ engines: layout.engines, record, lock: LOCKS[record.id], fetch,
                          runs: { uid: process.getuid!(), gid: process.getgid!(),
                                  path: runnerPath(node) },
                          progress: () => undefined });
    if (!installedAt(layout.engines, record)) {
      throw new Error("installed, yet not counted installed");
    }
    console.log(`${record.id} ${record.cli.install.version}: installed with no script, and ` +
                `ran (${Math.round((Date.now() - started) / 1000)} s)`);
  } catch (error) {
    failed.push(record.id);
    console.error(`${record.id} was not installed:`, error);
  }
}

const confined = await confinement(deviceSystem(), layout);
if (confined.state !== "held") {
  console.error(`this computer's runs can't be confined: ${confined.state}`);
  diagnose();
  process.exit(1);
}

/**
 * Where the profile failed, the evidence: the app's Node started under it, and under it with
 * each rule the last denials name, each run's exit or signal and what it said; what Seatbelt
 * logged it denied the Node (`log show`); and the crash report of its abort, which names the
 * code that aborted. So the next change is made from the evidence, not a guess.
 */
function diagnose(): void {
  const started = Date.now();
  const built = seatbeltProfile(1, 0);
  // Each denial the first diagnosis logged (#6045, darwin-arm64).
  const sysctls = '(allow sysctl-read (sysctl-name "security.mac.lockdown_mode_state") ' +
    '(sysctl-name "kern.bootargs"))';
  const root = '(allow file-read-data (literal "/"))';
  const variants: Array<[string, string]> = [
    ["as built", built],
    ["and the lockdown and boot-args sysctls", `${built}\n${sysctls}`],
    ["and reading / as data", `${built}\n${root}`],
    ["and both", `${built}\n${sysctls}\n${root}`],
    ["allow default", "(version 1)\n(allow default)"],
  ];
  for (const [name, profile] of variants) {
    const ran = spawnSync(SANDBOX_EXEC, ["-p", profile, `-DREAD_0=${dirname(node)}`, "--", node,
                                         "-e", "process.stdout.write('started')"],
                          { encoding: "utf8", timeout: 30_000, env: { PATH: "/usr/bin:/bin" } });
    console.error(`the app's Node under the profile ${name}: exit ${String(ran.status)}, ` +
                  `signal ${String(ran.signal)}, said ${JSON.stringify(ran.stdout)} ` +
                  `${JSON.stringify((ran.stderr ?? "").slice(-1000))}`);
  }
  // Seatbelt's denials of the Node and its launcher alone, every one.
  const log = spawnSync("/usr/bin/log", [
    "show", "--style", "compact", "--last", "3m", "--predicate",
    'eventMessage CONTAINS "Sandbox: node(" OR eventMessage CONTAINS "Sandbox: sandbox-exec("'],
                        { encoding: "utf8", timeout: 120_000 });
  const lines = (log.stdout ?? "").split("\n").filter((line) => line.includes("Sandbox: "));
  console.error(`Seatbelt's denials of the Node in the last 3 minutes (log show exit ` +
                `${String(log.status)}, ${lines.length} lines; ` +
                `${(log.stderr ?? "").slice(-300)}):`);
  for (const line of lines.slice(-1000)) {
    console.error(line);
  }
  // The newest crash report of a Node that aborted since this began, when the system wrote
  // one: its reason and the aborting thread's frames.
  const reports = join(process.env["HOME"] ?? "", "Library", "Logs", "DiagnosticReports");
  let newest: string | null = null;
  for (let tries = 0; tries < 10 && newest === null; tries++) {
    const found = existsSync(reports) ? readdirSync(reports)
      .filter((name) => name.startsWith("node") && name.endsWith(".ips"))
      .map((name) => join(reports, name))
      .filter((path) => statSync(path).mtimeMs >= started - 60_000)
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs) : [];
    newest = found[0] ?? null;
    if (newest === null) {
      spawnSync("/bin/sleep", ["1"]);
    }
  }
  if (newest === null) {
    console.error(`no crash report of a Node in ${reports}`);
    return;
  }
  const text = readFileSync(newest, "utf8");
  const body = JSON.parse(text.slice(text.indexOf("\n") + 1)) as {
    exception?: unknown; termination?: unknown; asi?: unknown; faultingThread?: number;
    threads?: Array<{ frames?: Array<{ imageIndex?: number; symbol?: string;
                                       symbolLocation?: number; imageOffset?: number }> }>;
    usedImages?: Array<{ name?: string; path?: string }>;
  };
  console.error(`the crash report ${newest}: ${JSON.stringify({
    exception: body.exception, termination: body.termination, asi: body.asi })}`);
  const frames = body.threads?.[body.faultingThread ?? 0]?.frames ?? [];
  for (const frame of frames.slice(0, 40)) {
    const image = body.usedImages?.[frame.imageIndex ?? -1];
    console.error(`  ${image?.name ?? image?.path ?? "?"} ${frame.symbol ?? "?"}` +
                  `+${String(frame.symbolLocation ?? frame.imageOffset ?? "?")}`);
  }
}
console.log("the run profile held at its self-test: a write inside, no read or socket outside");
for (const record of [...served().values()].filter(npmInstalled)) {
  if (failed.includes(record.id)) {
    continue;
  }
  const home = engineHome(layout, record);
  const bin = layout.bin(record);
  for (const argv of [record.cli.install.verify_argv, record.cli.login?.status_argv ?? null]) {
    if (argv === null) {
      continue;
    }
    const filled = argv.map((arg) => arg.replaceAll("{bin}", bin).replaceAll("{home}", home));
    const run = (each: readonly string[]) => spawnSync(each[0]!, each.slice(1), {
      cwd: home, env: engineEnv(record, home), encoding: "utf8", timeout: SHOWN_MS });
    const free = run(filled);
    const kept = run(engineCommand(confined, homeReach(layout, home), filled));
    if (kept.status !== free.status || kept.stdout !== free.stdout) {
      failed.push(`${record.id}'s ${argv.slice(1).join(" ")}, confined`);
      console.error(`${record.id}'s ${argv.slice(1).join(" ")} kept to its home exited ` +
                    `${String(kept.status ?? kept.signal)}, unconfined ${String(free.status)}; ` +
                    `it said: ${(kept.stderr ?? "").slice(-2000)}`);
    } else {
      console.log(`${record.id}'s ${argv.slice(1).join(" ")} ran kept to its home`);
    }
  }
}

// Recorded, not asserted: what the keychain answers Claude Code kept from securityd. It
// writes its sign-in to `.credentials.json` only when its keychain refuses fast: a `security`
// call past 2000 ms, or a read that exits other than 44 or 36, skips the write
// (`device-confine.md` §8). Unconfined in the user's session with `HOME` its engine home,
// `security`'s add hangs and the write lands nowhere (`device-install-helper-signin.md`), so
// nothing here calls `security` unconfined. Kept to its home: its read and write, each exit
// and time, bounded at `SECURITY_MS`, and where its own store write lands, from a random MCP
// client secret. No value is printed.
const SECURITY = "/usr/bin/security";
/** Past Claude Code's own 2000 ms, a bound on a call that hangs: its answer is the time. */
const SECURITY_MS = 10_000;
const claude = served().get("claude-code");
if (claude !== undefined && npmInstalled(claude) && !failed.includes(claude.id)) {
  const home = engineHome(layout, claude);
  const env = engineEnv(claude, home);
  const kept = (argv: readonly string[], bound = SECURITY_MS,
                extra: Record<string, string> = {}) => {
    const [command, ...args] = engineCommand(confined, homeReach(layout, home), argv);
    const started = Date.now();
    const ran = spawnSync(command!, args, { cwd: home, env: { ...env, ...extra },
                                            encoding: "utf8", timeout: bound });
    return { exit: ran.status ?? ran.signal, ms: Date.now() - started };
  };
  const service = `ta-confine-${randomBytes(8).toString("hex")}`;
  const find = kept([SECURITY, "find-generic-password", "-a", "ta-probe", "-s", service]);
  const add = kept([SECURITY, "add-generic-password", "-a", "ta-probe", "-s", service,
                    "-w", randomBytes(16).toString("hex")]);
  if (add.exit === 0) {
    kept([SECURITY, "delete-generic-password", "-a", "ta-probe", "-s", service]);
  }
  const credentials = join(env["CLAUDE_CONFIG_DIR"]!, ".credentials.json");
  const file = () => existsSync(credentials)
    ? { mode: (statSync(credentials).mode & 0o777).toString(8),
        keys: Object.keys(JSON.parse(readFileSync(credentials, "utf8")) as object).sort() }
    : null;
  rmSync(credentials, { force: true });
  const bin = layout.bin(claude);
  const store = kept([bin, "mcp", "add", "--scope", "user", "--transport", "http", "ta-probe",
                      "https://probe.invalid/mcp", "--client-id", "ta-probe", "--client-secret"],
                     SHOWN_MS, { MCP_CLIENT_SECRET: randomBytes(16).toString("hex") });
  const landed = file();
  kept([bin, "mcp", "remove", "ta-probe", "--scope", "user"], SHOWN_MS);
  rmSync(credentials, { force: true });
  console.log(`${claude.id} kept to its home, the keychain: ` +
              JSON.stringify({ find, add, store, file: landed }));
}

const terminal = SYSTEMS[deviceSystem()].terminal;
/**
 * Each process still running a sign-in here: one whose command names this probe's engines
 * folder (the CLI, `script`, the shell before it), or that shell's `cat`, by its parent.
 */
function left(): string[] {
  const rows = execFileSync("/bin/ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" })
    .split("\n").map((line) => line.trim().split(/\s+/)).filter((row) => row.length > 2);
  const ours = new Set(rows.filter((row) => row.slice(2).join(" ").includes(layout.engines))
    .map((row) => row[0]));
  return rows.filter((row) => ours.has(row[0]) || ours.has(row[1]))
    .map((row) => row.slice(2).join(" ").slice(0, 200));
}
for (const record of [...served().values()].filter(npmInstalled)) {
  if (!signsIn(record) || !signsInHere(record) || failed.includes(record.id)) {
    continue;
  }
  const started = Date.now();
  let shown: SigninReport | null = null;
  const signing = signIn(layout, confined, record, (report) => {
    if (report.state === "open" && shown === null) {
      shown = report;
      signing.cancel();
    }
  });
  const bound = setTimeout(() => signing.cancel(), SHOWN_MS);
  // Its end, within `ENDED_MS` of its cancel at the latest: one whose terminal outlives it
  // holds its output open, and never ends.
  const end = await Promise.race([signing.end, new Promise<null>((done) =>
    setTimeout(() => done(null), SHOWN_MS + ENDED_MS).unref())]);
  clearTimeout(bound);
  if (end === null) {
    failed.push(`${record.id}'s sign-in`);
    console.error(`${record.id}'s sign-in did not end within ${ENDED_MS / 1000} s of its ` +
                  `cancel; still running: ${JSON.stringify(left())}`);
    continue;
  }
  const page = shown as SigninReport | null;
  if (page === null || end.state !== "cancelled") {
    failed.push(`${record.id}'s sign-in`);
    console.error(`${record.id}'s login on the ${terminal} \`script\` showed no page of its ` +
                  `record's device shape in ${SHOWN_MS / 1000} s: it ended ${end.state}` +
                  `${end.reason === null ? "" : ` (${end.reason})`}`);
    // What the system's `script` itself says, piped as the runner pipes it, around a command
    // that prints no secret: whether the terminal or the CLI failed.
    const [command, ...args] = onTerminal(["/bin/echo", "on a terminal"], terminal);
    const echo = spawn(command!, args, { stdio: ["pipe", "pipe", "pipe"] });
    let said = "";
    echo.stdout.on("data", (data: Buffer) => { said += data.toString("utf8"); });
    echo.stderr.on("data", (data: Buffer) => { said += data.toString("utf8"); });
    const shut = setTimeout(() => echo.kill("SIGKILL"), 10_000);
    const exit = await new Promise((done) => echo.on("close", (code, signal) =>
      done(code ?? signal)));
    clearTimeout(shut);
    console.error(`the ${terminal} \`script\` around echo, its stdin a pipe left open: ` +
                  `exit ${String(exit)}, ${JSON.stringify(said.slice(0, 2000))}`);
    continue;
  }
  // Every process of it ended with it: its CLI, `script`, and what hands `script` its stdin.
  for (const deadline = Date.now() + ENDED_MS; left().length > 0 && Date.now() < deadline;) {
    await new Promise((done) => setTimeout(done, 200));
  }
  if (left().length > 0) {
    failed.push(`${record.id}'s sign-in`);
    console.error(`${record.id}'s sign-in ended at its cancel, but left running: ` +
                  JSON.stringify(left()));
    continue;
  }
  // Only the page's host and path: its state and challenge are the login's own.
  const url = new URL(page.url!);
  console.log(`${record.id}: its login on the ${terminal} \`script\` showed ${url.host}` +
              `${url.pathname}, of its record's device shape, and was cancelled ` +
              `(${Math.round((Date.now() - started) / 1000)} s)`);
}
if (failed.length > 0) {
  console.error(`failed: ${failed.join(", ")}`);
  process.exit(1);
}
