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
 * as the protected install holds it. Its home is the user's own engine home, made as either
 * kind of runner makes it (`engineHome`), with the system's keychain view (`homeKeychain`,
 * `device-signin-macos-store.md`): its own keychain preferences naming the System keychain its
 * default and search list. Then the probe's child, this same bundle run with
 * `--child <context>`, runs as the user in each context:
 *
 * - **D, the helper's way**: a launch daemon of the helper's own shape (`helperDaemon`: no
 *   `UserName`, no `SessionCreate`), whose root program starts the child as `Helper.#start`
 *   starts a runner (the user's ids, `runnerEnv`, a pipe at fd 3);
 * - **J, the job's own session**: the child started by root here with the user's ids, which
 *   `sudo` leaves in the job's security session, as the app's own runner's;
 * - **A, `launchctl asuser`**: the child run in the user's bootstrap, dropping root's ids
 *   itself; whether fd 3 survives `launchctl`;
 * - **G, a `gui/<uid>` launch agent**, only where that domain exists.
 *
 * In each, the child records: its launchd manager and the console's user; the user's real
 * search list and default keychain, first and last; the view's writing, from no preferences
 * of an earlier context's (its time, its error); the entry `security list-keychains -s` itself
 * writes for the System keychain, in a home of its own; the search list and default keychain
 * with `HOME` the engine home and the user's real home; a throwaway item added, found (never
 * its value) and deleted with each `HOME`, each call's exit and time; Claude Code's own store
 * written twice with random, non-credential MCP client secrets (`claude mcp add
 * --client-secret`, two servers), from no `.credentials.json` and no item, after each where it
 * landed (`.credentials.json` under `CLAUDE_CONFIG_DIR`, its mode, its top-level key names and
 * their count of entries, or a `Claude Code-credentials-<hash>` keychain item, by exit code
 * alone), then both removed; how many `SecurityAgent` processes ran; `claude auth status`'s
 * answer and time; the raw item, one write and the status check again, each kept to the
 * engine home as that context's runner keeps an engine's own command (`confined`:
 * `engineCommand` with `homeReach`, the device's own profile, each `security` call bounded by
 * `CONFINED_MS`); and the real `claude auth login` by `signIn`, kept so too (`confinement`, its
 * state recorded), its page shown of the record's device shape, then cancelled, every process
 * of it gone.
 *
 * D, J, A and G (where its domain is) each fail the job unless: the user's real search list and
 * default keychain are as they were; the view was written within `SECURITY_MS` and the engine
 * home's default and search list are then the System keychain; the file there names, as its
 * search list and default, the entry `security` writes for the System keychain; every
 * `security` call returned within `SECURITY_MS`; a raw add with `HOME` the engine home was
 * refused (195) and its find found none (44); both of Claude Code's writes
 * landed in `.credentials.json` (0600), the second adding to the first, with no keychain item
 * of its with either `HOME`; `auth status` answered, signed out, within `COMMAND_MS`; kept to
 * the engine home, the confinement held, the raw add was refused and its find found none (44),
 * each within `SECURITY_MS`, Claude Code's write landed in `.credentials.json` (0600) with no
 * keychain item of its, and `auth status` answered, signed out; and the login page showed and
 * the sign-in ended at its cancel, nothing of it left. The user's login
 * keychain, searched in the job's session right after D, must hold no Claude Code item; D's
 * confinement must have held, so its login ran kept as the helper's runner keeps it; and
 * nothing of the probe may be left (no item, plist, loaded service or process). It prints one
 * JSON line a context and exits 0 only then.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { installEngine } from "../../sandbox/runner/core/install.ts";
import { engineEnv } from "../../sandbox/runner/core/engine-env.ts";
import { homeOf } from "../../sandbox/runner/core/session.ts";
import { COMMAND_MS } from "../../sandbox/runner/protocol.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { served, type SignsIn } from "../../sources/src/served.ts";
import { runnerEnv } from "../helper/helper.ts";
import { runnerPath, SYSTEM_PATH } from "../install/env.ts";
import { DAEMON_LABEL, accountOf, helperDaemon, SYSTEMS } from "../install/system.ts";
import { confinement, engineCommand, homeReach } from "../runner/confine.ts";
import { cacheFolder, dataFolder, deviceLayout, engineHomeName } from "../runner/layout.ts";
import { signIn, type SigninReport } from "../runner/signin.ts";
import { engineHome, engineHomeEnv } from "../runner/signins.ts";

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
/** A home's default keychain in its own preference domain, as `security` reads it. */
const DEFAULT_READ = [SECURITY, "default-keychain", "-d", "user"] as const;
/** Each context the child runs in, in its order. */
const CONTEXTS = ["D", "J", "A", "G"] as const;
/** The view every engine home is given (`homeKeychain`). */
const VIEW = SYSTEMS.darwin.homeKeychain!;
/** A confined `security` call, bounded past `SECURITY_MS`: a hang shows as its time. */
const CONFINED_MS = 10_000;

/** One `security` or CLI call's exit and time; its output only where a step reads it. */
interface Ran {
  readonly exit: number | null;
  readonly ms: number;
}

function timed(argv: readonly string[], env: Record<string, string>,
               ms = COMMAND_MS): Ran & { out: string } {
  const started = Date.now();
  const done = spawnSync(argv[0]!, argv.slice(1), { env, encoding: "utf8", timeout: ms,
                                                    killSignal: "SIGKILL",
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

/** The probe's throwaway item's service in `context`, `which` its `HOME` or `confined`. */
const itemService = (context: string, which: string, run: string) =>
  `${LABEL}.${context}.${which}.${run}`;

/** The keychain paths `security` printed, one a line, quoted. */
const paths = (out: string): string[] => out.split("\n").map((line) => line.trim()
  .replace(/^"|"$/g, "")).filter(Boolean);

// -- the child, as the user, in one context ------------------------------------------------

/** A property list file as JSON (`plutil`), or null where it is not one. */
function readPlist(path: string): Record<string, unknown> | null {
  const done = timed(["/usr/bin/plutil", "-convert", "json", "-o", "-", path],
                     { PATH: SYSTEM_PATH });
  try {
    return done.exit === 0 ? JSON.parse(done.out) as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** What the child records in `context`, `engines` the root-owned install, `run` this run's id. */
async function child(context: string, engines: string, run: string): Promise<unknown> {
  const layout = deviceLayout(dataFolder("darwin", process.env), cacheFolder("darwin", process.env),
                              process.execPath, engines);
  const real = process.env["HOME"] ?? "";
  const shell = (argv: readonly string[]) => timed(argv, { PATH: SYSTEM_PATH, HOME: real })
    .out.trim();
  const where = {
    manager: shell(["launchctl", "managername"]),
    console: shell(["stat", "-f", "%Su", "/dev/console"]),
    uid: process.getuid!(),
    fd3: existsSync("/dev/fd/3"),
  };

  // The user's own search list and default keychain, first: the view must leave them be.
  const realView = () => ({
    list: paths(shell([SECURITY, "list-keychains", "-d", "user"])),
    default: paths(shell(DEFAULT_READ)),
  });
  const realBefore = realView();

  // The view, from no preferences of an earlier context's, so each writes its own.
  rmSync(join(homeOf(layout, engineHomeName(ENGINE)), "Library", "Preferences"),
         { recursive: true, force: true });
  const stepStarted = Date.now();
  let home: string | null = null;
  let stepError: string | null = null;
  try {
    home = engineHome(layout, ENGINE);
  } catch (error) {
    stepError = error instanceof Error ? error.message : String(error);
  }
  const step = { ms: Date.now() - stepStarted, error: stepError };
  if (home === null) {
    // A home whose view failed takes no run: nothing past it would be the device's.
    return { context, where, realBefore, step, realAfter: realView() };
  }

  // The System keychain's entry as `security` itself writes it, in a home of its own (a
  // search list's set checks no owner), against the file the device wrote in the engine home,
  // read back as it lies there. Its folder is made first: `security` makes none, and writes
  // nothing, exiting 0, where it is not.
  const scratch = mkdtempSync(join(tmpdir(), "ta-keychain-entry-"));
  mkdirSync(join(scratch, dirname(VIEW.path)), { recursive: true });
  const listed = timed([SECURITY, "list-keychains", "-d", "user", "-s", VIEW.entry.DbName],
                       { PATH: SYSTEM_PATH, HOME: scratch });
  const written = (readPlist(join(scratch, VIEW.path))?.["DLDBSearchList"] as unknown[]
    | undefined)?.[0] ?? null;
  rmSync(scratch, { recursive: true, force: true });
  const homeFile = readPlist(join(home, VIEW.path));
  const entry = { set: code(listed), written,
                  home: { search: homeFile?.["DLDBSearchList"] ?? null,
                          default: homeFile?.["DefaultKeychain"] ?? null } };

  // Each call starts as the runner starts an engine's own command (`signin.ts`,
  // `signins.ts`): in the engine home, on its record's environment there with the home's own
  // temporary folder (`engineHomeEnv`). Kept to its home, Claude Code exits 1 at once with a
  // working or temporary folder outside it.
  const env = engineHomeEnv(ENGINE, home);
  process.chdir(home);
  // This computer's confinement, as the context's runner proves it at its start, and an
  // engine's own command kept to its home as that runner keeps it (`jail`), or as it is.
  const kept = await confinement("darwin", layout);
  const reach = homeReach(layout, home);
  const jailed = (jail: boolean, argv: readonly string[]) => jail
    ? engineCommand(kept, reach, argv) : [...argv];
  const homes = { engine: home, real } as const;
  const securityEnv = (at: string) => ({ ...env, PATH: SYSTEM_PATH, HOME: at });
  const agents = () => shell(["/usr/bin/pgrep", "-x", "SecurityAgent"]).split("\n")
    .filter(Boolean).length;
  /** A throwaway item, its value random and never printed, added, found and deleted. */
  const rawItem = (at: string, which: string, jail: boolean, ms = COMMAND_MS) => {
    const service = itemService(context, which, run);
    const secret = randomBytes(16).toString("hex");
    return {
      add: code(timed(jailed(jail, [SECURITY, "add-generic-password", "-a", "ta-probe", "-s",
                                    service, "-w", secret]), securityEnv(at), ms)),
      find: code(timed(jailed(jail, [SECURITY, "find-generic-password", "-a", "ta-probe", "-s",
                                     service]), securityEnv(at), ms)),
      delete: code(timed(jailed(jail, [SECURITY, "delete-generic-password", "-a", "ta-probe",
                                       "-s", service]), securityEnv(at), ms)),
    };
  };
  const bin = layout.bin(ENGINE);
  const credentials = join(env["CLAUDE_CONFIG_DIR"] ?? "", ".credentials.json");
  const service = claudeService(home);
  const file = () => {
    if (!existsSync(credentials)) {
      return null;
    }
    const value: unknown = JSON.parse(readFileSync(credentials, "utf8"));
    const top = typeof value === "object" && value !== null ? value as Record<string, unknown>
      : {};
    return { mode: (statSync(credentials).mode & 0o777).toString(8),
             keys: Object.keys(top).sort(),
             // Each top-level key's count of entries: its names and values never read.
             entries: Object.values(top).reduce<number>((sum, each) =>
               sum + (typeof each === "object" && each !== null ? Object.keys(each).length : 0),
             0) };
  };
  const found = () => Object.fromEntries(Object.entries(homes).map(([name, at]) =>
    [name, code(timed([SECURITY, "find-generic-password", "-s", service], securityEnv(at)))]));
  // From no file and no item of the service, with either `HOME`, so what is found after is
  // this write's own: a write Claude Code skips leaves none.
  const cleared = () => {
    const deleted = Object.fromEntries(Object.entries(homes).map(([name, at]) =>
      [name, code(timed([SECURITY, "delete-generic-password", "-s", service], securityEnv(at)))]));
    rmSync(credentials, { force: true });
    return { cleared: deleted, file: file(), keychain: found() };
  };
  const mcpAdd = (jail: boolean, name: string) => code(timed(jailed(jail, [
    bin, "mcp", "add", "--scope", "user", "--transport", "http", name,
    `https://${name}.invalid/mcp`, "--client-id", name, "--client-secret"]),
    { ...env, MCP_CLIENT_SECRET: randomBytes(16).toString("hex") }));
  const mcpRemove = (jail: boolean, name: string) =>
    code(timed(jailed(jail, [bin, "mcp", "remove", name, "--scope", "user"]), env));
  const authStatus = (jail: boolean) => {
    const checked = timed(jailed(jail, [bin, "auth", "status"]), env);
    let loggedIn: unknown = null;
    try {
      loggedIn = (JSON.parse(checked.out) as { loggedIn?: unknown }).loggedIn ?? null;
    } catch {
      loggedIn = null;
    }
    return { ...code(checked), loggedIn };
  };

  // The search list and the default keychain, with each `HOME`.
  const keychains = Object.fromEntries(Object.entries(homes).map(([name, at]) => {
    const list = timed([SECURITY, "list-keychains", "-d", "user"], securityEnv(at));
    const preferred = timed(DEFAULT_READ, securityEnv(at));
    return [name, { list: { ...code(list), paths: paths(list.out) },
                    default: { ...code(preferred), paths: paths(preferred.out) } }];
  }));
  const securityAgent: Record<string, number> = { before: agents() };
  const item = Object.fromEntries(Object.entries(homes).map(([name, at]) =>
    [name, rawItem(at, name, false)]));
  securityAgent["item"] = agents();

  // Claude Code's own store, written twice with random MCP client secrets: where each landed.
  const before = cleared();
  const servers = ["ta-probe", "ta-probe-2"] as const;
  const writes = servers.map((name) => {
    const wrote = { add: mcpAdd(false, name), file: file(), keychain: found() };
    securityAgent[name] = agents();
    return wrote;
  });
  const removed = servers.map((name) => mcpRemove(false, name));
  const store = { before, writes };
  const gone = { remove: removed, file: file(), keychain: found() };
  const status = authStatus(false);

  // The same kept to the engine home, as the context's runner keeps an engine's own command,
  // the view as the device writes it, each `security` call bounded past Claude Code's own.
  const confined = (() => {
    const raw = rawItem(home, "confined", true, CONFINED_MS);
    const cleanBefore = cleared();
    const add = mcpAdd(true, "ta-probe");
    const wrote = { add, file: file(), keychain: found() };
    return { item: raw, store: { before: cleanBefore, ...wrote },
             remove: mcpRemove(true, "ta-probe"), status: authStatus(true),
             cleared: cleared() };
  })();

  // The real login, as the runner starts it: its page shown, then cancelled.
  const started = Date.now();
  let shownMs: number | null = null;
  const signing = signIn(layout, kept, ENGINE, (report: SigninReport) => {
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

  return { context, where, realBefore, step, entry, homes, keychains, item, securityAgent,
           service, store, gone, status, confined, confinement: kept.state, login,
           realAfter: realView() };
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
                    ...CONTEXTS.flatMap((context) => ["engine", "real", "confined"]
                      .map((which) => itemService(context, which, run)))];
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

  // What D, J, A and G assert: the device's view, the same in each.
  type Stored = { mode: string; keys: string[]; entries: number };
  type Child = {
    realBefore: unknown;
    realAfter: unknown;
    step: { ms: number; error: string | null };
    // Only once the view held: a home whose view failed takes no run.
    entry?: { set: Ran; written: unknown; home: { search: unknown; default: unknown } };
    keychains?: Record<string, { list: Ran & { paths: string[] };
                                 default: Ran & { paths: string[] } }>;
    item?: Record<string, Record<string, Ran>>;
    store?: { before: { cleared: Record<string, Ran>; file: Stored | null;
                        keychain: Record<string, Ran> };
              writes: { add: Ran; file: Stored | null; keychain: Record<string, Ran> }[] };
    gone?: { remove: Ran[]; keychain: Record<string, Ran> };
    status?: Ran & { loggedIn: unknown };
    login?: { shownMs: number | null; ended: string | null; left: number };
    confined?: { item: Record<string, Ran>;
                 store: { before: { file: Stored | null; keychain: Record<string, Ran> };
                          add: Ran; file: Stored | null; keychain: Record<string, Ran> };
                 status: Ran & { loggedIn: unknown } };
    // This computer's confinement (`confinement`), as the context's runner proves it.
    confinement?: string;
  };
  const childOf = (context: string): Child | null => {
    const ran = (records[context] as { child?: Partial<Child> | null } | undefined)?.child;
    return ran?.step === undefined ? null : ran as Child;
  };
  /** A value as JSON, each object's keys in order: the same entries compare equal. */
  const canon = (value: unknown) => JSON.stringify(value, (_key, each: unknown) =>
    typeof each === "object" && each !== null && !Array.isArray(each)
      ? Object.fromEntries(Object.entries(each).sort(([a], [b]) => a.localeCompare(b))) : each);
  /** Each find of Claude Code's item found none: looked for, and not there. */
  const none = (finds: Record<string, Ran>) => Object.values(finds)
    .every((find) => find.exit === 44);
  const asserted = (context: string, how: string, c: Child | null) => {
    said(`${context}: the child ran ${how}`, c !== null, { record: c !== null });
    if (c === null) {
      return;
    }
    said(`${context}: the user's real search list and default keychain are as they were`,
         JSON.stringify(c.realBefore) === JSON.stringify(c.realAfter),
         { before: c.realBefore, after: c.realAfter });
    const engine = c.keychains?.["engine"];
    const system = JSON.stringify([VIEW.entry.DbName]);
    said(`${context}: the engine home's view was written within ${SECURITY_MS} ms, its default ${
         ""}and search list then the System keychain`,
         c.step.error === null && c.step.ms < SECURITY_MS
         && engine?.default.exit === 0 && JSON.stringify(engine.default.paths) === system
         && engine.list.exit === 0 && JSON.stringify(engine.list.paths) === system,
         { step: c.step, view: engine ?? null });
    const { entry, keychains, item, store, gone, status, login, confined } = c;
    if (entry === undefined || keychains === undefined || item === undefined
        || store === undefined || gone === undefined || status === undefined
        || login === undefined || confined === undefined) {
      return;
    }
    said(`${context}: the home's file names, as search list and default, the entry security ${
         ""}writes for the System keychain`,
         entry.set.exit === 0 && entry.written !== null
         && canon(entry.home.search) === canon([entry.written])
         && canon(entry.home.default) === canon([entry.written]), entry);
    const calls = [...Object.values(keychains).flatMap((each) => [each.list, each.default]),
                   ...Object.values(item).flatMap((each) => Object.values(each)),
                   ...Object.values(store.before.cleared),
                   ...Object.values(store.before.keychain),
                   ...store.writes.flatMap((write) => Object.values(write.keychain)),
                   ...Object.values(gone.keychain)];
    said(`${context}: every security call returned within ${SECURITY_MS} ms`,
         calls.every((call) => call.exit !== null && call.ms < SECURITY_MS),
         { ms: calls.map((call) => call.ms) });
    const raw = item["engine"];
    said(`${context}: a raw add with HOME the engine home is refused (195), its find finds none`,
         raw?.["add"]?.exit === 195 && raw["find"]?.exit === 44,
         { add: raw?.["add"] ?? null, find: raw?.["find"] ?? null });
    const [first, second] = store.writes;
    said(`${context}: both of Claude Code's writes landed in .credentials.json (0600), no ${""
         }keychain item of its with either HOME`,
         store.before.file === null && none(store.before.keychain)
         && first?.add.exit === 0 && first.file?.mode === "600" && first.file.keys.length > 0
         && none(first.keychain)
         && second?.add.exit === 0 && second.file?.mode === "600"
         && second.file.entries > first.file.entries && none(second.keychain),
         { before: store.before.file, writes: store.writes });
    said(`${context}: claude auth status answered, signed out, within ${COMMAND_MS} ms`,
         status.exit !== null && status.ms < COMMAND_MS && status.loggedIn === false, status);
    // Kept to the engine home as its runner keeps an engine's own command: the keychain
    // refuses fast, so Claude Code's sign-in lands in its home's file.
    const jailed = confined.item;
    said(`${context}: kept to the engine home, its confinement held, a raw add is refused and ${
         ""}its find finds none (44), each within ${SECURITY_MS} ms`,
         c.confinement === "held" && typeof jailed["add"]?.exit === "number"
         && jailed["add"].exit !== 0 && jailed["add"].ms < SECURITY_MS
         && jailed["find"]?.exit === 44 && jailed["find"].ms < SECURITY_MS,
         { confinement: c.confinement ?? null, item: jailed });
    said(`${context}: kept to the engine home, Claude Code's write landed in .credentials.json ${
         ""}(0600), no keychain item of its, and auth status answered, signed out`,
         confined.store.before.file === null && none(confined.store.before.keychain)
         && confined.store.add.exit === 0 && confined.store.file?.mode === "600"
         && confined.store.file.keys.length > 0 && none(confined.store.keychain)
         && confined.status.exit !== null && confined.status.ms < COMMAND_MS
         && confined.status.loggedIn === false,
         { store: confined.store, status: confined.status });
    said(`${context}: the login showed its page and ended at its cancel, nothing of it left`,
         login.shownMs !== null && login.ended === "cancelled" && login.left === 0, login);
  };

  const d = childOf("D");
  asserted("D", "under the helper's launch daemon", d);
  // The helper's runner signs in kept to the engine's home, so D's login ran so too.
  said("D: this computer's confinement held, as the helper's runner proves it at its start",
       d?.confinement === "held", { confinement: d?.confinement ?? null });
  // A 44 means looked for and not found only where the user's login keychain is searched
  // there: J, in the same session with the real HOME, adds and finds a raw item of its own.
  const j = childOf("J");
  const loginSearched = j?.item?.["real"]?.["add"]?.exit === 0
    && j.item["real"]?.["find"]?.exit === 0;
  said("D: no Claude Code item in the user's login keychain, looked for in the job's session",
       itemAfterD === 44 && loginSearched, { find: itemAfterD, loginSearched });
  asserted("J", "in the job's own session", j);
  asserted("A", "by launchctl asuser", childOf("A"));
  const gui = (records["G"] as { domain?: number | null } | undefined)?.domain ?? null;
  if (gui === 0) {
    asserted("G", "as a gui/<uid> launch agent", childOf("G"));
  } else {
    console.log(JSON.stringify({ check: "G: no gui/<uid> domain here, so none asserted",
                                 domain: gui }));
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
