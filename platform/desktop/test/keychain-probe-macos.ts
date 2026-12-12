/**
 * The keychain probe (`docs/decisions/untangle-2026-11/device-install-helper-signin.md`), run by
 * `root.mjs keychain-probe-macos.ts` as root on CI's throwaway macOS runner alone: where a
 * runner started by a root launch daemon, as the protected install's helper starts it, keeps
 * Claude Code's sign-in, and whether that context can reach the user's login keychain at all.
 * It signs in to nothing, reaches no host but the registry its engine installs from, and its
 * only values are random ones made for it, never printed: it records codes, counts, times and
 * paths alone.
 *
 * Claude Code is installed from its record's lock into a root-owned folder (`installEngine`),
 * as the protected install holds it. Its home is the user's own engine home, as either kind of
 * runner reads it (`engineHome`). Then the probe's child, this same bundle run with
 * `--child <context>`, runs as the user in each context:
 *
 * - **D, the helper's way** (asserted): a launch daemon of the helper's own shape
 *   (`helperDaemon`: no `UserName`, no `SessionCreate`), whose root program starts the child as
 *   `Helper.#start` starts a runner (the user's ids, `runnerEnv`, a pipe at fd 3);
 * - **J, the job's own session** (recorded): the child started by root here with the user's
 *   ids, which `sudo` leaves in the job's security session;
 * - **A, `launchctl asuser`** (recorded): the child run in the user's bootstrap, dropping
 *   root's ids itself; whether fd 3 survives `launchctl`;
 * - **G, a `gui/<uid>` launch agent** (recorded), only where that domain exists.
 *
 * In each, the child records: its launchd manager and the console's user; the keychain search
 * list and default keychain with `HOME` the engine home (as Claude Code's `security` calls see
 * it) and the user's real home; a throwaway item added, found (never its value) and deleted
 * with each `HOME`, each call's exit and time; Claude Code's own store written with a random,
 * non-credential MCP client secret (`claude mcp add --client-secret`), from no
 * `.credentials.json` (an earlier context's removed, so a write it skips leaves none), then
 * where it landed (`.credentials.json` under `CLAUDE_CONFIG_DIR`, its mode and its top-level key names, or a
 * `Claude Code-credentials-<hash>` keychain item, by exit code alone), then removed;
 * `claude auth status`'s answer and time; and the real `claude auth login` by `signIn`, kept
 * as that context's runner keeps it (`confinement`, its state recorded), its page shown of the
 * record's device shape, then cancelled, every process of it gone.
 *
 * D fails the job unless: every `security` call returned within `SECURITY_MS`; Claude Code's
 * write landed in `.credentials.json` (0600), and no keychain item of its was made, there or
 * in the user's login keychain (looked for in the job's session, before the cleanup); `auth
 * status` answered, signed out, within `COMMAND_MS`; its confinement held (`confinement`), so
 * the login ran kept as the helper's runner keeps it; the login page showed and the sign-in
 * ended at its cancel, nothing of it left; and nothing of the probe is left (no item, plist,
 * loaded service or process). It prints one JSON line a context and exits 0 only then.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, chownSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { installEngine } from "../../sandbox/runner/core/install.ts";
import { engineEnv } from "../../sandbox/runner/core/engine-env.ts";
import { COMMAND_MS } from "../../sandbox/runner/protocol.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { served, type SignsIn } from "../../sources/src/served.ts";
import { runnerEnv } from "../helper/helper.ts";
import { runnerPath } from "../install/env.ts";
import { DAEMON_LABEL, accountOf, helperDaemon, SYSTEMS } from "../install/system.ts";
import { confinement } from "../runner/confine.ts";
import { dataFolder, deviceLayout, engineHomeName } from "../runner/layout.ts";
import { signIn, type SigninReport } from "../runner/signin.ts";
import { engineHome } from "../runner/signins.ts";

/**
 * Claude Code 2.1.309's own bound on a `security` call: past it the call counts as transient,
 * and a sign-in's write is skipped, not written to its file (the research's §2).
 */
const SECURITY_MS = 2000;
/** How long a login may take to show its page, and a cancelled one to end (`engines.ts`). */
const SHOWN_MS = 90_000;
const ENDED_MS = 30_000;
/** How long a context's child may take, all its steps: a liveness bound. */
const CHILD_MS = 5 * 60_000;
const ENGINE = served().get("claude-code") as SignsIn;
const LABEL = "io.tinyassets.keychain-probe";
const WORK = "/private/tmp/ta-keychain-probe";
const SECURITY = "/usr/bin/security";
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

/** One `security` or CLI call's exit and time; its output only where a step reads it. */
interface Ran {
  readonly exit: number | null;
  readonly ms: number;
}

function timed(argv: readonly string[], env: Record<string, string>): Ran & { out: string } {
  const started = Date.now();
  const done = spawnSync(argv[0]!, argv.slice(1), { env, encoding: "utf8", timeout: COMMAND_MS,
                                                    stdio: ["ignore", "pipe", "pipe"] });
  return { exit: done.status, ms: Date.now() - started, out: done.stdout ?? "" };
}

/** `ran` without its output: what a record holds. */
const code = ({ exit, ms }: Ran): Ran => ({ exit, ms });

/** Claude Code's keychain service for the engine home `home` (the research's §2). */
function claudeService(home: string): string {
  const configDir = engineEnv(ENGINE, home)["CLAUDE_CONFIG_DIR"] ?? "";
  return `Claude Code-credentials-${createHash("sha256").update(configDir).digest("hex")
    .slice(0, 8)}`;
}

/** The probe's throwaway item's service in `context`, with `HOME` the `home` it names. */
const itemService = (context: string, home: "engine" | "real", run: string) =>
  `${LABEL}.${context}.${home}.${run}`;

/** The keychain paths `security` printed, one a line, quoted. */
const paths = (out: string): string[] => out.split("\n").map((line) => line.trim()
  .replace(/^"|"$/g, "")).filter(Boolean);

// -- the child, as the user, in one context ------------------------------------------------

/** What the child records in `context`, `engines` the root-owned install, `run` this run's id. */
async function child(context: string, engines: string, run: string): Promise<unknown> {
  const layout = deviceLayout(dataFolder("darwin", process.env), process.execPath, engines);
  const home = engineHome(layout, ENGINE);
  const env = engineEnv(ENGINE, home);
  const real = process.env["HOME"] ?? "";
  const homes = { engine: home, real } as const;
  const securityEnv = (at: string) => ({ ...env, PATH: SYSTEM_PATH, HOME: at });
  const shell = (argv: readonly string[]) => timed(argv, { PATH: SYSTEM_PATH, HOME: real })
    .out.trim();

  const where = {
    manager: shell(["launchctl", "managername"]),
    console: shell(["stat", "-f", "%Su", "/dev/console"]),
    uid: process.getuid!(),
    fd3: existsSync("/dev/fd/3"),
  };

  // The search list and the default keychain, with each `HOME`.
  const keychains = Object.fromEntries(Object.entries(homes).map(([name, at]) => {
    const list = timed([SECURITY, "list-keychains"], securityEnv(at));
    const preferred = timed([SECURITY, "default-keychain"], securityEnv(at));
    return [name, { list: { ...code(list), paths: paths(list.out) },
                    default: { ...code(preferred), paths: paths(preferred.out) } }];
  }));

  // A throwaway item, its value random and never printed, added, found and deleted.
  const item = Object.fromEntries(Object.entries(homes).map(([name, at]) => {
    const service = itemService(context, name as "engine" | "real", run);
    const secret = randomBytes(16).toString("hex");
    return [name, {
      add: code(timed([SECURITY, "add-generic-password", "-a", "ta-probe", "-s", service,
                       "-w", secret], securityEnv(at))),
      find: code(timed([SECURITY, "find-generic-password", "-a", "ta-probe", "-s", service],
                       securityEnv(at))),
      delete: code(timed([SECURITY, "delete-generic-password", "-a", "ta-probe", "-s", service],
                         securityEnv(at))),
    }];
  }));

  // Claude Code's own store, written with a random MCP client secret: where it landed.
  const bin = layout.bin(ENGINE);
  const credentials = join(env["CLAUDE_CONFIG_DIR"] ?? "", ".credentials.json");
  const service = claudeService(home);
  const file = () => {
    if (!existsSync(credentials)) {
      return null;
    }
    const value: unknown = JSON.parse(readFileSync(credentials, "utf8"));
    return { mode: (statSync(credentials).mode & 0o777).toString(8),
             keys: typeof value === "object" && value !== null ? Object.keys(value).sort() : [] };
  };
  const found = () => Object.fromEntries(Object.entries(homes).map(([name, at]) =>
    [name, code(timed([SECURITY, "find-generic-password", "-s", service], securityEnv(at)))]));
  // Each context from no file and no item of the service, with either `HOME`, so what it
  // finds after is its own write, never an earlier context's: a write Claude Code skips (a
  // keychain call past its 2000 ms) leaves none. Each delete is bounded as every call is.
  const cleared = Object.fromEntries(Object.entries(homes).map(([name, at]) =>
    [name, code(timed([SECURITY, "delete-generic-password", "-s", service], securityEnv(at)))]));
  rmSync(credentials, { force: true });
  const before = { cleared, file: file(), keychain: found() };
  const added = timed([bin, "mcp", "add", "--scope", "user", "--transport", "http", "ta-probe",
                       "https://probe.invalid/mcp", "--client-id", "ta-probe", "--client-secret"],
                      { ...env, MCP_CLIENT_SECRET: randomBytes(16).toString("hex") });
  const store = { before, add: code(added), file: file(), keychain: found() };
  const removed = timed([bin, "mcp", "remove", "ta-probe", "--scope", "user"], env);
  const gone = { remove: code(removed), file: file(), keychain: found() };

  // The record's status check, as a run reads the sign-in.
  const checked = timed([bin, "auth", "status"], env);
  const status = { ...code(checked), loggedIn: (() => {
    try {
      return (JSON.parse(checked.out) as { loggedIn?: unknown }).loggedIn ?? null;
    } catch {
      return null;
    }
  })() };

  // The real login, as the runner starts it: its page shown, then cancelled.
  const started = Date.now();
  let shownMs: number | null = null;
  const confined = await confinement("darwin", layout);
  const signing = signIn(layout, confined, ENGINE, (report: SigninReport) => {
    if (report.state === "open" && shownMs === null) {
      shownMs = Date.now() - started;
      signing.cancel();
    }
  });
  const bound = setTimeout(() => signing.cancel(), SHOWN_MS);
  const end = await Promise.race([signing.end, new Promise<null>((done) =>
    setTimeout(() => done(null), SHOWN_MS + ENDED_MS).unref())]);
  clearTimeout(bound);
  // Each process of the sign-in: one whose command names the engine's folder (the CLI,
  // `script`, the shell before it), or that shell's `cat`, by its parent (`engines.ts`).
  const left = () => {
    const rows = timed(["/bin/ps", "-axo", "pid=,ppid=,command="], { PATH: SYSTEM_PATH }).out
      .split("\n").map((line) => line.trim().split(/\s+/)).filter((row) => row.length > 2);
    const ours = new Set(rows.filter((row) => row.slice(2).join(" ")
      .includes(join(engines, ENGINE.id))).map((row) => row[0]));
    return rows.filter((row) => ours.has(row[0]) || ours.has(row[1])).length;
  };
  for (const deadline = Date.now() + ENDED_MS; left() > 0 && Date.now() < deadline;) {
    await new Promise((done) => setTimeout(done, 200));
  }
  const login = { shownMs, ended: end?.state ?? null, left: left() };

  return { context, where, homes, keychains, item, service, store, gone, status,
           confined: confined.state, login };
}

// -- the daemon's root program: the child started as the helper starts its runner -----------

/** The child started in `context` as `Helper.#start` starts a runner, as `uid`. */
function asHelper(context: string, engines: string, run: string, uid: number): ChildProcess {
  const account = accountOf(SYSTEMS.darwin, uid)!;
  return spawn(process.execPath, [process.argv[1]!, "--child", context, engines, run], {
    uid: account.uid, gid: account.gid, cwd: account.home,
    env: runnerEnv(account, process.execPath), stdio: ["ignore", "inherit", "inherit", "pipe"] });
}

/** The audit session lines of `pid`'s security context, as root reads them; numbers alone. */
function session(pid: number | undefined): string[] {
  if (pid === undefined) {
    return [];
  }
  return timed(["launchctl", "procinfo", String(pid)], { PATH: SYSTEM_PATH }).out.split("\n")
    .map((line) => line.trim()).filter((line) => /^asid\b|audit session/i.test(line))
    .slice(0, 4);
}

/** A child's exit, or null past `CHILD_MS`. */
function exited(started: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => {
    const bound = setTimeout(() => {
      started.kill("SIGKILL");
      resolve(null);
    }, CHILD_MS);
    started.once("exit", (exit) => {
      clearTimeout(bound);
      resolve(exit);
    });
  });
}

// -- root's main -----------------------------------------------------------------------------

/** What a context's child wrote, once it has; null if it wrote nothing. */
function result(out: string): unknown {
  return existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) as unknown : null;
}

/** `path` waited for, up to `CHILD_MS`, a liveness bound. */
async function waited(path: string): Promise<boolean> {
  for (const deadline = Date.now() + CHILD_MS; !existsSync(path) && Date.now() < deadline;) {
    await new Promise((done) => setTimeout(done, 500));
  }
  return existsSync(path);
}

async function main(): Promise<void> {
  const uid = Number(process.env["SUDO_UID"]);
  if (process.getuid?.() !== 0 || process.platform !== "darwin" || !Number.isInteger(uid)) {
    throw new Error("the keychain probe runs as root on a Mac, by root.mjs's sudo");
  }
  const account = accountOf(SYSTEMS.darwin, uid);
  if (account === null) {
    throw new Error(`no account for uid ${uid}`);
  }
  const data = dataFolder("darwin", {}, account.home);
  if (existsSync(data)) {
    throw new Error(`${data} is there already: the probe runs only where it makes it`);
  }
  const run = randomBytes(6).toString("hex");
  const engines = join(WORK, "engines");
  const out = join(WORK, "out");
  const daemonPlist = `/Library/LaunchDaemons/${LABEL}.plist`;
  const agentPlist = join(WORK, `${LABEL}.agent.plist`);
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(engines, { recursive: true, mode: 0o755 });
  chmodSync(WORK, 0o755);
  // The children's records, the user's to write and root's to read.
  mkdirSync(out, { mode: 0o700 });
  chownSync(out, account.uid, account.gid);
  const outOf = (context: string) => join(out, `${context}.json`);
  // Each keychain service the probe may have written, and a `security` call as the user, in
  // the job's own session, with their real home.
  const services = [claudeService(join(data, "homes", engineHomeName(ENGINE))),
                    ...["D", "J", "A", "G"].flatMap((context) => (["engine", "real"] as const)
                      .map((home) => itemService(context, home, run)))];
  const asUser = (argv: readonly string[]) => spawnSync(argv[0]!, argv.slice(1), {
    uid: account.uid, gid: account.gid, env: { PATH: SYSTEM_PATH, HOME: account.home },
    stdio: "ignore", timeout: COMMAND_MS }).status;
  const records: Record<string, unknown> = {};
  let itemAfterD: number | null = null;
  let held = true;
  const said = (check: string, ok: boolean, ran: unknown) => {
    held &&= ok;
    console.log(JSON.stringify({ check, ok, ran }));
  };
  try {
    await installEngine({ engines, record: ENGINE, lock: LOCKS[ENGINE.id], fetch,
                          runs: { uid: account.uid, gid: account.gid,
                                  path: runnerPath(process.execPath) },
                          progress: () => undefined });

    // D first, on a fresh engine home: a launch daemon of the helper's shape, its program
    // starting the child as the helper starts its runner.
    {
      const argv = [process.execPath, process.argv[1]!, "--daemon", engines, run, String(uid)];
      writeFileSync(daemonPlist, helperDaemon(argv).replace(`<string>${DAEMON_LABEL}</string>`,
                                                            `<string>${LABEL}</string>`),
                    { mode: 0o644 });
      const loaded = timed(["launchctl", "bootstrap", "system", daemonPlist],
                           { PATH: SYSTEM_PATH });
      const daemon = join(WORK, "daemon.json");
      const came = loaded.exit === 0 && await waited(daemon);
      timed(["launchctl", "bootout", `system/${LABEL}`], { PATH: SYSTEM_PATH });
      rmSync(daemonPlist, { force: true });
      records["D"] = { loaded: code(loaded), ...came ? result(daemon) as object : {},
                       child: result(outOf("D")) };
      // Claude Code's item, looked for as the user in the job's own session with the real
      // `HOME`, its login keychain's: before the cleanup below deletes any.
      itemAfterD = asUser([SECURITY, "find-generic-password", "-s", services[0]!]);
    }

    // J: the job's own session, which sudo kept.
    {
      const job = session(process.ppid);
      const started = spawn(process.execPath, [process.argv[1]!, "--child", "J", engines, run], {
        uid: account.uid, gid: account.gid, cwd: account.home,
        env: runnerEnv(account, process.execPath), stdio: ["ignore", "inherit", "inherit"] });
      const asid = session(started.pid);
      records["J"] = { exit: await exited(started), job, asid, child: result(outOf("J")) };
    }

    // A: `launchctl asuser`, the child dropping root's ids itself.
    {
      const started = spawn("launchctl", ["asuser", String(uid), process.execPath,
                                          process.argv[1]!, "--child", "A", engines, run,
                                          "--drop", `${account.uid}:${account.gid}`], {
        cwd: account.home, env: runnerEnv(account, process.execPath),
        stdio: ["ignore", "inherit", "inherit", "pipe"] });
      const asid = session(started.pid);
      records["A"] = { exit: await exited(started), asid, child: result(outOf("A")) };
    }

    // G: a launch agent in the user's GUI domain, where there is one.
    {
      const domain = timed(["launchctl", "print", `gui/${uid}`], { PATH: SYSTEM_PATH });
      let child: unknown = null;
      if (domain.exit === 0) {
        writeFileSync(agentPlist, helperDaemon([process.execPath, process.argv[1]!, "--child",
                                                "G", engines, run])
          .replace(`<string>${DAEMON_LABEL}</string>`, `<string>${LABEL}.agent</string>`),
                      { mode: 0o644 });
        const loaded = timed(["launchctl", "bootstrap", `gui/${uid}`, agentPlist],
                             { PATH: SYSTEM_PATH });
        child = loaded.exit === 0 && await waited(outOf("G")) ? result(outOf("G"))
          : { loaded: code(loaded) };
        timed(["launchctl", "bootout", `gui/${uid}/${LABEL}.agent`], { PATH: SYSTEM_PATH });
      }
      records["G"] = { domain: domain.exit, child };
    }
  } finally {
    // Whatever happened: no service, plist or item of the probe's left.
    timed(["launchctl", "bootout", `system/${LABEL}`], { PATH: SYSTEM_PATH });
    timed(["launchctl", "bootout", `gui/${uid}/${LABEL}.agent`], { PATH: SYSTEM_PATH });
    rmSync(daemonPlist, { force: true });
    for (const service of services) {
      asUser([SECURITY, "delete-generic-password", "-s", service]);
    }
  }

  for (const [context, record] of Object.entries(records)) {
    console.log(JSON.stringify({ context, record }));
  }

  // What D asserts: the helper's way.
  type Child = {
    keychains: Record<string, { list: Ran; default: Ran }>;
    item: Record<string, Record<string, Ran>>;
    store: { before: { cleared: Record<string, Ran>; file: unknown;
                       keychain: Record<string, Ran> };
             add: Ran; file: { mode: string; keys: string[] } | null;
             keychain: Record<string, Ran> };
    gone: { remove: Ran; keychain: Record<string, Ran> };
    status: Ran & { loggedIn: unknown };
    confined: string;
    login: { shownMs: number | null; ended: string | null; left: number };
  };
  const d = (records["D"] as { child: Child | null } | undefined)?.child ?? null;
  said("D: the child ran under the helper's launch daemon", d !== null, { record: d !== null });
  if (d !== null) {
    const calls = [...Object.values(d.keychains).flatMap((each) => [each.list, each.default]),
                   ...Object.values(d.item).flatMap((each) => Object.values(each)),
                   ...Object.values(d.store.before.cleared),
                   ...Object.values(d.store.before.keychain),
                   ...Object.values(d.store.keychain), ...Object.values(d.gone.keychain)];
    said(`D: every security call returned within ${SECURITY_MS} ms`,
         calls.every((call) => call.exit !== null && call.ms < SECURITY_MS),
         { ms: calls.map((call) => call.ms) });
    said("D: Claude Code's store landed in .credentials.json (0600), no keychain item of its",
         d.store.before.file === null
         && Object.values(d.store.before.keychain).every((find) => find.exit !== 0)
         && d.store.add.exit === 0 && d.store.file?.mode === "600"
         && d.store.file.keys.length > 0
         && Object.values(d.store.keychain).every((find) => find.exit !== 0),
         { add: d.store.add.exit, file: d.store.file, keychain: d.store.keychain });
    // A 44 means looked for and not found only where the user's login keychain is searched
    // there: J, in the same session with the real HOME, adds and finds a raw item of its own.
    const j = (records["J"] as { child: Child | null } | undefined)?.child ?? null;
    const loginSearched = j?.item["real"]?.["add"]?.exit === 0
      && j.item["real"]?.["find"]?.exit === 0;
    said("D: no Claude Code item in the user's login keychain, looked for in the job's session",
         itemAfterD === 44 && loginSearched, { find: itemAfterD, loginSearched });
    said(`D: claude auth status answered, signed out, within ${COMMAND_MS} ms`,
         d.status.exit !== null && d.status.ms < COMMAND_MS && d.status.loggedIn === false,
         d.status);
    // The helper's runner signs in kept to the engine's home, so its login below ran so too.
    said("D: this computer's confinement held, as the helper's runner proves it at its start",
         d.confined === "held", { confined: d.confined });
    said("D: the login showed its page and ended at its cancel, nothing of it left",
         d.login.shownMs !== null && d.login.ended === "cancelled" && d.login.left === 0,
         d.login);
  }
  const leftRunning = timed(["/bin/ps", "-axo", "command="], { PATH: SYSTEM_PATH }).out
    .split("\n").filter((line) => line.includes(WORK)).length;
  rmSync(WORK, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
  const loaded = [`system/${LABEL}`, `gui/${uid}/${LABEL}.agent`]
    .map((service) => timed(["launchctl", "print", service], { PATH: SYSTEM_PATH }).exit);
  // Each item the probe may have made, looked for as the user, its value never asked.
  const items = services.map((service) =>
    asUser([SECURITY, "find-generic-password", "-s", service]));
  said("nothing of the probe is left", leftRunning === 0 && !existsSync(daemonPlist)
       && !existsSync(WORK) && loaded.every((exit) => exit !== 0)
       && items.every((exit) => exit !== 0), { leftRunning, loaded, items });
  process.exit(held ? 0 : 1);
}

// -- entry -----------------------------------------------------------------------------------

const [, , mode, ...args] = process.argv;
if (mode === "--child") {
  // `--child <context> <engines> <run> [--drop <uid>:<gid>]`, as the user.
  const [context, engines, run, drop, ids] = args;
  if (drop === "--drop") {
    const [uid, gid] = ids!.split(":").map(Number);
    process.setgroups!([gid!]);
    process.setgid!(gid!);
    process.setuid!(uid!);
  }
  const record = await child(context!, engines!, run!);
  writeFileSync(join(WORK, "out", `${context}.json`), JSON.stringify(record));
  process.exit(0);
} else if (mode === "--daemon") {
  // `--daemon <engines> <run> <uid>`, as root under launchd.
  const [engines, run, uid] = args;
  const own = session(process.pid);
  const started = asHelper("D", engines!, run!, Number(uid));
  const asid = session(started.pid);
  const exit = await exited(started);
  writeFileSync(join(WORK, "daemon.json"), JSON.stringify({ exit, own, asid }));
  process.exit(0);
} else {
  await main();
}
